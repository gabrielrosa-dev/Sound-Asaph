"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function service() {
  const contents = new Map();
  const folder = {
    getFilesByName: name => ({ hasNext: () => contents.has(name), next: () => ({
      getBlob: () => ({ getDataAsString: () => contents.get(name) }),
      setContent: value => { contents.set(name, value); }
    }) }),
    createFile: (name, value) => { contents.set(name, value); }
  };
  const lock = { waitLock() {}, hasLock: () => true, releaseLock() {} };
  const context = {
    LockService: { getScriptLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => ({ FOLDER_ID: "folder", ADMIN_PASSWORD: "test-secret" })[key] }) },
    DriveApp: { getFolderById: () => folder },
    Utilities: { formatDate: () => "2026-12-01" },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: value => ({ setMimeType: () => value }) },
    MimeType: { PLAIN_TEXT: "text" }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8"), context);
  const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { post, get: () => JSON.parse(context.doGet()),
    getPersonal: name => JSON.parse(context.doGet({ parameter: { action: "personalRepertoire", name } })) };
}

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
  const profile = { id: "pessoa-1", name: "Pessoa", role: "member", instruments: ["Teclado"], vocals: [] };
  const first = api.post({ action: "personalProfile", name: "Pessoa", profile, createOnly: true });
  assert.deepEqual(api.getPersonal("pessoa").profile, profile);
  const concurrent = api.post({ action: "personalProfile", name: "Pessoa", createOnly: true,
    profile: { ...profile, id: "pessoa-2" } });
  assert.equal(concurrent.profile.id, "pessoa-1");
  assert.equal(concurrent.version, first.version);
  api.post({ action: "personalSet", name: "Pessoa", date: "2026-12-13", session: "morning",
    entry: { id: "musica", transpose: 0, capo: 0 } });
  assert.match(api.post({ action: "personalProfile", name: "Pessoa", profile, expectedVersion: first.version }).error, /mudou/);
  const current = api.getPersonal("Pessoa");
  const updated = api.post({ action: "personalProfile", name: "Pessoa", expectedVersion: current.version,
    profile: { ...profile, instruments: ["Baixo"] } });
  assert.deepEqual(updated.profile.instruments, ["Baixo"]);
  assert.equal(updated.repertoires["2026-12-13"].morning.length, 1);
  assert.match(api.post({ action: "personalProfile", name: "Pessoa", expectedVersion: updated.version,
    profile: { ...profile, name: "Outra" } }).error, /inválido/);
});

test("prioridades de instrumentos e vocais são preservadas e validadas", () => {
  const api = service();
  const invalid = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: [], vocals: ["Inválido"] } });
  assert.match(invalid.error, /Funções inválidas/);
  const valid = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: ["Baixo", "Teclado"], vocals: ["Tenor", "Melodia"] } });
  assert.deepEqual(valid.members[0].vocals, ["Tenor", "Melodia"]);
  assert.deepEqual(valid.members[0].instruments, ["Baixo", "Teclado"]);
  assert.match(api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: [], vocal: "Melodia" } }).error, /Atualize/);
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
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: ["Baixo"], vocal: "" } });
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
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: ["Baixo"], vocal: "" } });
  assert.match(api.post({ action: "save", password: "wrong", expectedVersion: initial.version, schedule: initial }).error, /Senha/);
  const changed = api.post({ action: "register", member: { id: "two", name: "Outra", instruments: [], vocal: "Tenor" } });
  assert.match(api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial }).error, /mudou/);
  assert.equal(api.get().members.length, 2);
  changed.version = 0;
  const saved = api.post({ action: "save", password: "test-secret", expectedVersion: 2, schedule: changed });
  assert.equal(saved.version, 3);
});

test("votação só altera datas válidas durante o período aberto", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: [], vocal: "Tenor" } });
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
