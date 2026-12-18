"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function service(initialFiles = {}, initialSheetRows = []) {
  const contents = new Map();
  Object.entries(initialFiles).forEach(([name, value]) => contents.set(name, value));
  const folder = {
    getFilesByName: name => ({ hasNext: () => contents.has(name), next: () => ({
      getBlob: () => ({ getDataAsString: () => contents.get(name) }),
      setContent: value => { contents.set(name, value); }
    }) }),
    createFile: (name, value) => { contents.set(name, value); }
  };
  const sheetRows = initialSheetRows.map(row => [...row]);
  const sheet = {
    getLastRow: () => {
      for (let index = sheetRows.length - 1; index >= 0; index--) {
        if (sheetRows[index] && sheetRows[index].some(value => value !== "" && value !== undefined)) return index + 1;
      }
      return 0;
    },
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => Array.from({ length: rowCount }, (_, rowOffset) =>
        Array.from({ length: columnCount }, (_, columnOffset) =>
          sheetRows[row + rowOffset - 1]?.[column + columnOffset - 1] ?? "")),
      setValues: values => values.forEach((valuesRow, rowOffset) => {
        const target = sheetRows[row + rowOffset - 1] || [];
        valuesRow.forEach((value, columnOffset) => { target[column + columnOffset - 1] = value; });
        sheetRows[row + rowOffset - 1] = target;
      }),
      clearContent: () => {
        for (let rowOffset = 0; rowOffset < rowCount; rowOffset++) {
          for (let columnOffset = 0; columnOffset < columnCount; columnOffset++) {
            if (sheetRows[row + rowOffset - 1]) sheetRows[row + rowOffset - 1][column + columnOffset - 1] = "";
          }
        }
      }
    })
  };
  const sheets = new Map();
  const spreadsheet = {
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => { sheets.set(name, sheet); return sheet; }
  };
  const properties = new Map([
    ["FOLDER_ID", "folder"],
    ["SPREADSHEET_ID", "spreadsheet"],
    ["ADMIN_PASSWORD", "test-secret"]
  ]);
  const lock = { waitLock() {}, hasLock: () => true, releaseLock() {} };
  const context = {
    LockService: { getScriptLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => properties.set(key, value)
    }) },
    DriveApp: { getFolderById: () => folder },
    SpreadsheetApp: { openById: () => spreadsheet },
    Utilities: { formatDate: () => "2026-12-01", getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) => crypto.createHmac("sha256", key).update(value).digest(),
      base64EncodeWebSafe: bytes => Buffer.from(bytes).toString("base64url") },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: value => ({ setMimeType: () => value }) },
    MimeType: { PLAIN_TEXT: "text" }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8"), context);
  const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { post, get: () => JSON.parse(context.doGet()),
    getCapabilities: () => JSON.parse(context.doGet({ parameter: { action: "capabilities" } })),
    getPersonal: name => JSON.parse(context.doGet({ parameter: { action: "personalRepertoire", name } })),
    getUsersSheet: () => sheetRows.map(row => [...row]),
    getLegacy: name => contents.get(name), setProperty: (key, value) => properties.set(key, value) };
}

test("Apps Script declara suporte a papéis fixos", () => {
  const api = service();
  assert.deepEqual(api.getCapabilities(), { fixedRoles: true, uniqueLeader: false });
});

test("líder único migra administradores e protege nomeações, conta e senha", () => {
  const api = service();
  const make = (name, id, role) => ({ name, id, role, instruments: ["Teclado"], vocals: [] });
  const leader = make("Lider.Um", "leader", "admin");
  const former = make("Antigo.Lider", "former", "admin");
  const member = make("Pessoa.Um", "member", "member");
  for (const profile of [leader, former, member]) {
    api.post({ action: "personalProfile", name: profile.name, profile, createOnly: true, password: "test-secret" });
  }
  api.setProperty("LEADER_NAME", leader.name);
  assert.equal(api.getCapabilities().uniqueLeader, true);
  assert.equal(api.getPersonal(leader.name).profile.role, "admin");
  assert.equal(api.getPersonal(former.name).profile.role, "subleader");
  assert.match(api.post({ action: "leaderLogin", name: leader.name, password: "errada" }).error, /Senha/);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  assert.ok(token);
  const asLeader = { actor: leader.name, leaderToken: token };
  const asSub = { actor: former.name };
  assert.equal(api.post({ action: "adminListUsers", ...asSub }).users.length, 3);
  const createdBySub = api.post({ action: "adminCreateUser", ...asSub,
    profile: { name: "Nova.Pessoa", instruments: ["Teclado"], vocals: [] } });
  assert.equal(createdBySub.user.profile.role, "member");
  assert.match(api.post({ action: "adminUpdateUser", ...asSub, name: member.name, expectedVersion: 1,
    profile: { ...member, role: "subleader" } }).error, /exclusivo do líder/);
  assert.match(api.post({ action: "adminUpdateUser", ...asLeader, name: member.name, expectedVersion: 1,
    profile: { ...member, role: "admin" } }).error, /líder configurado/);
  const promoted = api.post({ action: "adminUpdateUser", ...asLeader, name: member.name, expectedVersion: 1,
    profile: { ...member, role: "subleader" } });
  assert.equal(promoted.user.profile.role, "subleader");
  assert.match(api.post({ action: "adminSetUserActive", ...asLeader, name: leader.name, expectedVersion: 1, active: false }).error, /não pode ser desativado/);
  assert.match(api.post({ action: "personalRename", oldName: leader.name, name: "Lider.Novo",
    profile: { ...leader, name: "Lider.Novo" }, expectedVersion: 1 }).error, /exclusivo do líder/);
  assert.match(api.post({ action: "personalProfile", name: "Outra.Pessoa", createOnly: true,
    profile: make("Outra.Pessoa", leader.id, "member") }).error, /ID de perfil/);
  assert.match(api.post({ action: "save", password: "test-secret", expectedVersion: 0, schedule: api.get() }).error, /Nome de acesso inválido/);
  const saved = api.post({ action: "save", ...asSub, expectedVersion: 0, schedule: api.get() });
  assert.equal(saved.version, 1);
  const renamed = api.post({ action: "personalRename", ...asLeader, oldName: leader.name, name: "Lider.Novo",
    profile: { ...leader, name: "Lider.Novo" }, expectedVersion: 1 });
  assert.equal(renamed.profile.id, leader.id);
  assert.equal(api.getPersonal("Lider.Novo").profile.role, "admin");
  api.setProperty("ADMIN_PASSWORD", "changed");
  assert.match(api.post({ action: "adminListUsers", actor: "Lider.Novo", leaderToken: token }).error, /exclusivo do líder/);
});

test("cadastro livre e cadastro administrativo criam somente membros", () => {
  const api = service();
  const leader = { id: "leader", name: "Lider.Um", role: "admin", instruments: ["Teclado"], vocals: [] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.setProperty("LEADER_NAME", leader.name);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const profile = { id: "member", name: "Pessoa.Um", role: "member", instruments: ["Violão"], vocals: [] };
  assert.equal(api.post({ action: "personalProfile", name: profile.name, profile, createOnly: true }).profile.role, "member");
  assert.match(api.post({ action: "personalProfile", name: "Pessoa.Dois", createOnly: true,
    profile: { ...profile, id: "other", name: "Pessoa.Dois", role: "subleader" } }).error, /Somente o líder/);
  const result = api.post({ action: "adminCreateUser", actor: leader.name, leaderToken: token,
    profile: { name: "Pessoa.Dois", role: "admin", instruments: ["Baixo"], vocals: [] } });
  assert.equal(result.user.profile.role, "member");
  assert.match(api.post({ action: "adminCreateUser", actor: leader.name, leaderToken: token,
    profile: { name: profile.name, instruments: ["Baixo"], vocals: [] } }).error, /Já existe/);
});

test("configuração sem líder existente não permite cadastrar sobre uma planilha vazia", () => {
  const api = service();
  api.setProperty("LEADER_NAME", "Inexistente.Um");
  const profile = { id: "p", name: "Pessoa.Um", role: "member", instruments: ["Teclado"], vocals: [] };
  assert.match(api.post({ action: "personalProfile", name: profile.name, profile, createOnly: true }).error, /líder ativo existente/);
});

test("repertórios pessoais sincronizam por nome sem alterar repertórios de outros usuários", () => {
  const api = service();
  const date = "2026-12-13";
  const entry = { id: "musica", transpose: 2, capo: 3 };
  const added = api.post({ action: "personalSet", name: "  Pessoa  Um ", date, session: "morning", entry });
  assert.deepEqual(added.repertoires[date].morning, [entry]);
  assert.deepEqual(api.getPersonal("pessoa um"), added);
  assert.deepEqual(api.getPersonal("Outra pessoa").repertoires, {});
  const changed = api.post({ action: "personalSet", name: "PESSOA UM", date, session: "morning", entry: { ...entry, capo: 1 } });
  assert.equal(changed.repertoires[date].morning[0].capo, 1);
  api.post({ action: "personalSet", name: "Outra pessoa", date, session: "morning", entry });
  const removed = api.post({ action: "personalRemove", name: "Pessoa Um", date, session: "morning", id: entry.id });
  assert.deepEqual(removed.repertoires[date].morning, []);
  assert.deepEqual(api.getPersonal("Outra pessoa").repertoires[date].morning, [entry]);
  assert.match(api.post({ action: "personalSet", name: "Pessoa", date: "2026-12-14", session: "morning", entry }).error, /inválido/);
  assert.match(api.post({ action: "personalSet", name: "Pessoa", date, session: "morning", entry: { ...entry, capo: 13 } }).error, /inválida/);
  assert.deepEqual(api.get().repertoires, {});
});

test("cópia de repertório compartilhado anterior não sobrescreve ajustes pessoais", () => {
  const api = service();
  const date = "2026-12-13";
  const shared = { id: "musica", transpose: 0, capo: 0 };
  api.post({ action: "addRepertoire", date, session: "morning", entry: shared });
  api.post({ action: "addRepertoire", date, session: "morning", entry: { id: "outra", transpose: 1, capo: 0 } });
  api.post({ action: "personalSet", name: "Pessoa", date, session: "morning", entry: { ...shared, capo: 2 } });
  const imported = api.post({ action: "personalImportShared", name: "Pessoa", date, session: "morning" });
  assert.equal(imported.repertoires[date].morning.length, 2);
  assert.equal(imported.repertoires[date].morning[0].capo, 2);
  assert.equal(api.get().repertoires[date].morning[0].capo, 0);
  const localOnly = { id: "local", transpose: 0, capo: 1 };
  const fromLocal = api.post({ action: "personalImportShared", name: "Pessoa", date, session: "evening", entries: [localOnly] });
  assert.deepEqual(fromLocal.repertoires[date].evening, [localOnly]);
});

test("perfil pessoal é recuperado pelo nome e não sobrescreve criação concorrente", () => {
  const api = service();
  const profile = { id: "pessoa-1", name: "Pessoa.Um", role: "member", instruments: ["Teclado"], vocals: [] };
  const first = api.post({ action: "personalProfile", name: "Pessoa.Um", profile, createOnly: true });
  assert.deepEqual(api.getPersonal("pessoa.um").profile, profile);
  assert.equal(api.getUsersSheet()[1][0], "Pessoa.Um");
  assert.equal(api.getUsersSheet()[1][3], "member");
  const concurrent = api.post({ action: "personalProfile", name: "Pessoa.Um", createOnly: true,
    profile: { ...profile, id: "pessoa-2" } });
  assert.equal(concurrent.profile.id, "pessoa-1");
  assert.equal(concurrent.version, first.version);
  api.post({ action: "personalSet", name: "Pessoa.Um", date: "2026-12-13", session: "morning",
    entry: { id: "musica", transpose: 0, capo: 0 } });
  assert.match(api.post({ action: "personalProfile", name: "Pessoa.Um", profile, expectedVersion: first.version }).error, /mudou/);
  const current = api.getPersonal("Pessoa.Um");
  const updated = api.post({ action: "personalProfile", name: "Pessoa.Um", expectedVersion: current.version,
    profile: { ...profile, instruments: ["Baixo"] } });
  assert.deepEqual(updated.profile.instruments, ["Baixo"]);
  assert.equal(updated.repertoires["2026-12-13"].morning.length, 1);
  assert.match(api.post({ action: "personalProfile", name: "Pessoa.Um", expectedVersion: updated.version,
    profile: { ...profile, name: "Outra.Pessoa" } }).error, /inválido/);
  assert.equal(api.getLegacy("repertorios-pessoais.json"), undefined);
});

test("papéis permanecem fixos no perfil e criar ou promover líder exige senha", () => {
  const api = service();
  const member = { id: "membro", name: "Pessoa.Um", role: "member", instruments: ["Teclado"], vocals: [] };
  const leader = { ...member, id: "lider", name: "Lider.Um", role: "admin" };
  assert.match(api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true }).error, /Senha/);
  assert.equal(api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" }).profile.role, "admin");
  const created = api.post({ action: "personalProfile", name: member.name, profile: member, createOnly: true });
  assert.match(api.post({ action: "personalProfile", name: member.name, profile: { ...member, role: "admin" },
    expectedVersion: created.version }).error, /administração/);
  assert.match(api.post({ action: "personalRename", oldName: member.name, name: "Pessoa.Dois",
    profile: { ...member, name: "Pessoa.Dois", role: "admin" }, expectedVersion: created.version }).error, /administração/);
  assert.equal(api.getPersonal(member.name).profile.role, "member");
  const promoted = api.post({ action: "adminUpdateUser", password: "test-secret", name: member.name,
    expectedVersion: created.version, profile: { ...member, role: "admin" } });
  assert.equal(promoted.user.profile.role, "admin");
});

test("descrições das datas especiais sobrevivem a gravações de clientes antigos", () => {
  const api = service();
  const initial = api.get();
  initial.dates.push("2026-12-24");
  initial.dateDescriptions["2026-12-24"] = "Culto especial";
  const saved = api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial });
  assert.equal(saved.dateDescriptions["2026-12-24"], "Culto especial");
  delete saved.dateDescriptions;
  const legacySave = api.post({ action: "save", password: "test-secret", expectedVersion: saved.version, schedule: saved });
  assert.equal(legacySave.dateDescriptions["2026-12-24"], "Culto especial");
  delete legacySave.dateDescriptions;
  legacySave.dates = [];
  const removed = api.post({ action: "save", password: "test-secret", expectedVersion: legacySave.version, schedule: legacySave });
  assert.deepEqual(removed.dateDescriptions, {});
});

test("novos perfis exigem Nome.Sobrenome e contas antigas são migradas da cópia JSON", () => {
  const legacy = [{
    name: "pessoa antiga",
    version: 1,
    repertoires: {},
    profile: { id: "legacy", name: "Pessoa Antiga", role: "member", instruments: ["Teclado"], vocals: [] }
  }];
  const api = service({ "repertorios-pessoais.json": JSON.stringify(legacy) });
  assert.deepEqual(api.getPersonal("Pessoa Antiga").profile, legacy[0].profile);
  assert.equal(api.getUsersSheet()[1][0], "Pessoa Antiga");
  assert.equal(api.getLegacy("repertorios-pessoais.json"), JSON.stringify(legacy));
  const invalid = api.post({ action: "personalProfile", name: "Pessoa Nova",
    profile: { id: "legacy-new", name: "Pessoa Nova", role: "member", instruments: ["Teclado"], vocals: [] }, createOnly: true });
  assert.match(invalid.error, /Nome\.Sobrenome/);
  const valid = api.post({ action: "personalProfile", name: "Maria.D'Ávila",
    profile: { id: "nova", name: "Maria.D'Ávila", role: "member", instruments: ["Violão"], vocals: [] }, createOnly: true });
  assert.equal(valid.profile.name, "Maria.D'Ávila");
});

test("aba de cadastros antiga ganha coluna Ativo sem desativar usuários existentes", () => {
  const headers = ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)", "ID do perfil", "Repertórios (JSON)"];
  const rows = [headers, ["Ana.Silva", "Ana.Silva", 3, "member", '["Violão"]', "[]", "ana-1", "{}"]];
  const api = service({}, rows);
  assert.equal(api.getPersonal("Ana.Silva").active, true);
  assert.equal(api.getUsersSheet()[0][8], "Ativo");
  assert.equal(api.getUsersSheet()[1][8], true);
});

test("mudar usuário de acesso renomeia o perfil sem perder repertório ou vínculo com a escala", () => {
  const api = service();
  const profile = { id: "ana-1", name: "Ana.Silva", role: "member", instruments: ["Teclado"], vocals: [] };
  api.post({ action: "personalProfile", name: profile.name, profile, createOnly: true });
  api.post({ action: "personalSet", name: profile.name, date: "2026-12-13", session: "morning",
    entry: { id: "musica", transpose: 2, capo: 1 } });
  api.post({ action: "register", member: profile });
  const account = api.getPersonal(profile.name);
  const renamed = api.post({ action: "personalRename", oldName: profile.name, name: "Ana.Teste",
    expectedVersion: account.version, profile: { ...profile, name: "Ana.Teste", vocals: ["Melodia"] } });
  assert.equal(renamed.profile.name, "Ana.Teste");
  assert.equal(renamed.profile.id, profile.id);
  assert.deepEqual(renamed.repertoires["2026-12-13"].morning, [{ id: "musica", transpose: 2, capo: 1 }]);
  assert.equal(api.getPersonal(profile.name).profile, null);
  assert.equal(api.get().members[0].name, "Ana.Teste");
  assert.deepEqual(api.get().members[0].vocals, ["Melodia"]);

  api.post({ action: "personalProfile", name: "Outra.Pessoa",
    profile: { id: "outra-1", name: "Outra.Pessoa", role: "member", instruments: ["Violão"], vocals: [] }, createOnly: true });
  assert.match(api.post({ action: "personalRename", oldName: "Ana.Teste", name: "Outra.Pessoa",
    expectedVersion: renamed.version, profile: { ...renamed.profile, name: "Outra.Pessoa" } }).error, /Já existe/);
});

test("admin autentica edição e desativação, preservando o repertório pessoal", () => {
  const api = service();
  const profile = { id: "member-1", name: "Pessoa.Um", role: "member", instruments: ["Teclado"], vocals: [] };
  api.post({ action: "personalProfile", name: profile.name, profile, createOnly: true });
  api.post({ action: "personalSet", name: profile.name, date: "2026-12-13", session: "morning",
    entry: { id: "musica", transpose: 1, capo: 2 } });
  api.post({ action: "register", member: profile });
  const initialSchedule = api.get();
  initialSchedule.dates.push("2026-12-13");
  initialSchedule.periods["2026-12"] = { start: "2026-12-01", end: "2026-12-31", locked: false };
  initialSchedule.availability[profile.id] = ["2026-12-13"];
  initialSchedule.assignments["2026-12-13"] = [profile.id];
  api.post({ action: "save", password: "test-secret", expectedVersion: initialSchedule.version, schedule: initialSchedule });

  assert.match(api.post({ action: "adminListUsers" }).error, /Senha/);
  assert.match(api.post({ action: "adminListUsers", password: "wrong" }).error, /Senha/);
  const listed = api.post({ action: "adminListUsers", password: "test-secret" });
  assert.equal(listed.users.length, 1);
  const updated = api.post({ action: "adminUpdateUser", password: "test-secret", name: profile.name,
    expectedVersion: listed.users[0].version,
    profile: { ...profile, name: "Maria.Silva", instruments: ["Baixo"] } });
  assert.equal(updated.user.profile.name, "Maria.Silva");
  assert.equal(api.get().members[0].name, "Maria.Silva");
  assert.deepEqual(api.getPersonal("Maria.Silva").repertoires["2026-12-13"].morning,
    [{ id: "musica", transpose: 1, capo: 2 }]);
  assert.match(api.post({ action: "register", member: profile }).error, /alterado pelo líder/);

  const deactivated = api.post({ action: "adminSetUserActive", password: "test-secret", name: "Maria.Silva",
    expectedVersion: updated.user.version, active: false });
  assert.equal(deactivated.user.active, false);
  assert.equal(api.get().members.length, 0);
  assert.deepEqual(api.get().availability, {});
  assert.deepEqual(api.get().assignments["2026-12-13"], []);
  assert.equal(api.getPersonal("Maria.Silva").active, false);
  assert.equal(api.getPersonal("Maria.Silva").repertoires["2026-12-13"].morning.length, 1);
  assert.match(api.post({ action: "register", member: { ...profile, name: "Maria.Silva" } }).error, /desativado/);

  const reactivated = api.post({ action: "adminSetUserActive", password: "test-secret", name: "Maria.Silva",
    expectedVersion: deactivated.user.version, active: true });
  assert.equal(reactivated.user.active, true);
  assert.equal(api.post({ action: "register", member: { ...profile, name: "Maria.Silva", instruments: ["Baixo"] } }).members.length, 1);
});

test("prioridades de instrumentos e vocais são preservadas e validadas", () => {
  const api = service();
  assert.match(api.post({ action: "register", member: { id: "bad-name", name: "Pessoa", instruments: ["Teclado"], vocals: [] } }).error, /Nome\.Sobrenome/);
  const invalid = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: [], vocals: ["Inválido"] } });
  assert.match(invalid.error, /Funções inválidas/);
  const valid = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: ["Baixo", "Teclado"], vocals: ["Tenor", "Melodia"] } });
  assert.deepEqual(valid.members[0].vocals, ["Tenor", "Melodia"]);
  assert.deepEqual(valid.members[0].instruments, ["Baixo", "Teclado"]);
  assert.match(api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: [], vocal: "Melodia" } }).error, /Atualize/);
  assert.deepEqual(api.get().members[0].vocals, ["Tenor", "Melodia"]);
});

test("repertórios são salvos por domingo e turno e preservados em clientes antigos", () => {
  const api = service();
  const initial = api.get();
  initial.repertoires["2026-12-06"] = {
    morning: [{ id: "musica", transpose: 3, capo: 2 }],
    evening: [{ id: "musica", transpose: -1, capo: 0 }]
  };
  const saved = api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial });
  assert.deepEqual(api.get().repertoires["2026-12-06"], initial.repertoires["2026-12-06"]);
  delete saved.repertoires;
  const oldClient = api.post({ action: "save", password: "test-secret", expectedVersion: saved.version, schedule: saved });
  assert.deepEqual(oldClient.repertoires["2026-12-06"], initial.repertoires["2026-12-06"]);
  oldClient.repertoires["2026-12-07"] = { morning: [], evening: [] };
  assert.match(api.post({ action: "save", password: "test-secret", expectedVersion: oldClient.version, schedule: oldClient }).error, /Data de repertório/);
  assert.equal(api.get().version, oldClient.version);
});

test("membros adicionam músicas sem senha, sem sobrescrever outras entradas ou a escala", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: ["Baixo"], vocal: "" } });
  const entry = { id: "musica", transpose: 2, capo: 3 };
  const added = api.post({ action: "addRepertoire", date: "2026-12-06", session: "morning", entry });
  assert.equal(added.version, initial.version + 1);
  assert.deepEqual(added.repertoires["2026-12-06"].morning, [entry]);
  assert.deepEqual(added.members, initial.members);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-06", session: "morning", entry: { ...entry, capo: 5 } }).error, /já está/);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-07", session: "morning", entry }).error, /inválida/);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-06", session: "evening", entry: { ...entry, capo: 13 } }).error, /inválida/);
  assert.deepEqual(api.get(), added);
  const otherTurn = api.post({ action: "addRepertoire", date: "2026-12-06", session: "evening", entry });
  assert.deepEqual(otherTurn.repertoires["2026-12-06"].evening, [entry]);
});

test("senha e versão evitam sobrescrever alterações concorrentes", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: ["Baixo"], vocal: "" } });
  assert.match(api.post({ action: "save", password: "wrong", expectedVersion: initial.version, schedule: initial }).error, /Senha/);
  const changed = api.post({ action: "register", member: { id: "two", name: "Outra.Pessoa", instruments: [], vocal: "Tenor" } });
  assert.match(api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial }).error, /mudou/);
  assert.equal(api.get().members.length, 2);
  changed.version = 0;
  const saved = api.post({ action: "save", password: "test-secret", expectedVersion: 2, schedule: changed });
  assert.equal(saved.version, 3);
});

test("votação só altera datas válidas durante o período aberto", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: [], vocal: "Tenor" } });
  initial.periods["2026-12"] = { start: "2026-12-01", end: "2026-12-05", locked: false };
  initial.dates.push("2026-12-03");
  api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial });
  assert.match(api.post({ action: "availability", memberId: "one", date: "2026-12-02", available: true }).error, /não cadastrada/);
  const voted = api.post({ action: "availability", memberId: "one", date: "2026-12-03", available: true });
  assert.deepEqual(voted.availability.one, ["2026-12-03"]);
  voted.periods["2026-12"].locked = true;
  api.post({ action: "save", password: "test-secret", expectedVersion: voted.version, schedule: voted });
  assert.match(api.post({ action: "availability", memberId: "one", date: "2026-12-03", available: false }).error, /fechado/);
});
