"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function service(initialFiles = {}, initialSheetRows = []) {
  const contents = new Map();
  let failScheduleWrite = false;
  let googlePicture = "";
  let photoStatus = 200;
  let photoFetches = 0;
  Object.entries(initialFiles).forEach(([name, value]) => contents.set(name, value));
  const folder = {
    getFilesByName: name => ({ hasNext: () => contents.has(name), next: () => ({
      getBlob: () => ({ getDataAsString: () => contents.get(name) }),
      setContent: value => {
        if (name === "escala.json" && failScheduleWrite) { failScheduleWrite = false; throw new Error("Falha simulada no Drive"); }
        contents.set(name, value);
      }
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
    ["ADMIN_PASSWORD", "test-secret"],
    ["GOOGLE_CLIENT_ID", "test-client"]
  ]);
  const lock = { waitLock() {}, hasLock: () => true, releaseLock() {} };
  const context = {
    LockService: { getScriptLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => properties.set(key, value)
    }) },
    GmailApp: { sendEmail: (recipient, subject, body, options) => contents.set(`invite:${recipient}`, { subject, body, options }) },
    UrlFetchApp: { fetch: url => url.startsWith("https://oauth2.googleapis.com/") ? ({
      getResponseCode: () => 200,
      getContentText: () => JSON.stringify({
        aud: properties.get("GOOGLE_CLIENT_ID") || "test-client",
        email_verified: "true",
        iss: "accounts.google.com",
        email: "novo.usuario@gmail.com",
        name: "Novo Usuario",
        sub: "google-id-1",
        exp: Math.floor(Date.now() / 1000) + 3600,
        picture: googlePicture
      })
    }) : (photoFetches++, {
      getResponseCode: () => photoStatus,
      getBlob: () => ({ getContentType: () => "image/jpeg", getBytes: () => Buffer.from([255, 216, 255, 217]) })
    }) },
    DriveApp: { getFolderById: () => folder },
    SpreadsheetApp: { openById: () => spreadsheet, flush: () => {} },
    Utilities: { formatDate: () => "2026-12-01", getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) => crypto.createHmac("sha256", key).update(value).digest(),
      base64EncodeWebSafe: bytes => Buffer.from(bytes).toString("base64url"),
      base64Encode: bytes => Buffer.from(bytes).toString("base64") },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: value => ({ setMimeType: () => value }) },
    MimeType: { PLAIN_TEXT: "text" }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "apps-script", "Code.gs"), "utf8"), context);
  const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { post, get: memberId => JSON.parse(context.doGet({ parameter: { memberId } })),
    getCapabilities: () => JSON.parse(context.doGet({ parameter: { action: "capabilities" } })),
    getPersonal: name => JSON.parse(context.doGet({ parameter: { action: "personalRepertoire", name } })),
    getUsersSheet: () => sheetRows.map(row => [...row]),
    getLegacy: name => contents.get(name), setProperty: (key, value) => properties.set(key, value),
    failNextScheduleWrite: () => { failScheduleWrite = true; },
    setGooglePicture: value => { googlePicture = value; }, setPhotoStatus: value => { photoStatus = value; },
    getPhotoFetches: () => photoFetches };
}

test("Apps Script declara suporte a papéis fixos", () => {
  const api = service();
  assert.deepEqual(api.getCapabilities(), { fixedRoles: true, uniqueLeader: false, multipleLeaders: true, sharedPlanning: true, rehearsalPlanning: true, votingPromptAccounts: true, morningPolicy: true, googleRegistration: true, profilePhotos: true, googlePhotoImport: true });
});

test("Google solicita cadastro antes de criar membro e aceita funções vazias", () => {
  const api = service();
  const login = api.post({ action: "googleLogin", idToken: "valid-google-token" });
  assert.equal(login.account, null);
  assert.equal(api.getPersonal("Novo.Usuario").profile, null);
  const response = api.post({ action: "googleRegister", idToken: "valid-google-token",
    profile: { name: "Novo.Usuario", instruments: [], vocals: [] } });
  assert.equal(response.email, "novo.usuario@gmail.com");
  assert.equal(response.account.profile.role, "member");
  assert.deepEqual(response.account.profile.instruments, []);
  assert.deepEqual(response.account.profile.vocals, []);
  assert.equal(response.account.profile.email, "novo.usuario@gmail.com");
  assert.equal(api.getPersonal("Novo.Usuario").profile.role, "member");
  assert.equal(api.post({ action: "googleLogin", idToken: "valid-google-token" }).account.profile.id, response.account.profile.id);
  assert.match(api.post({ action: "googleRegister", idToken: "valid-google-token",
    profile: { name: "Outro.Nome", instruments: [], vocals: [] } }).error, /já possui cadastro/i);
});

test("cadastro Google não sobrescreve nome existente e bloqueia conta desativada", () => {
  const api = service();
  const existing = { id: "existing", name: "Novo.Usuario", role: "member", instruments: [], vocals: [] };
  api.post({ action: "personalProfile", name: existing.name, profile: existing, createOnly: true });
  assert.match(api.post({ action: "googleRegister", idToken: "valid-google-token",
    profile: { name: existing.name, instruments: [], vocals: [] } }).error, /já existe/i);
  assert.equal(api.getPersonal(existing.name).profile.id, "existing");
  const inactive = service({}, [
    ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)", "ID do perfil", "Repertórios (JSON)", "Ativo", "Avisos de votação (JSON)", "E-mail Google"],
    ["Novo.Usuario", "Novo.Usuario", 1, "member", "[]", "[]", "inactive", "{}", false, "[]", "novo.usuario@gmail.com"]
  ]);
  assert.match(inactive.post({ action: "googleLogin", idToken: "valid-google-token" }).error, /desativado/i);
});

test("foto sincroniza, é preservada por clientes antigos e pode ser removida", () => {
  const api = service();
  const photo = "data:image/jpeg;base64,/9j/2Q==";
  const member = { id: "membro-foto", name: "Foto.Teste", role: "member", instruments: [], vocals: [], photo };
  const created = api.post({ action: "personalProfile", name: member.name, profile: member, createOnly: true });
  assert.equal(created.profile.photo, photo);
  assert.equal(api.getPersonal(member.name).profile.photo, photo);
  assert.equal(api.getUsersSheet()[0][11], "Foto do perfil");
  assert.deepEqual(api.post({ action: "schedulePhotos", memberIds: [member.id] }).photos, { [member.id]: photo });
  const legacy = { ...member };
  delete legacy.photo;
  const updated = api.post({ action: "personalProfile", name: member.name, profile: legacy,
    createOnly: false, expectedVersion: created.version });
  assert.equal(updated.profile.photo, photo);
  const removed = api.post({ action: "personalProfile", name: member.name, profile: { ...legacy, photo: "" },
    createOnly: false, expectedVersion: updated.version });
  assert.equal(removed.profile.photo, undefined);
  assert.deepEqual(api.post({ action: "schedulePhotos", memberIds: [member.id] }).photos, {});
  assert.match(api.post({ action: "personalProfile", name: member.name, profile: { ...legacy, photo: "data:image/svg+xml;base64,AAAA" },
    createOnly: false, expectedVersion: removed.version }).error, /foto/i);
});

test("foto Google é importada sem sobrescrever escolha nem restaurar foto removida", () => {
  const api = service();
  api.setGooglePicture("https://lh3.googleusercontent.com/a/foto=s96-c");
  const response = api.post({ action: "googleRegister", idToken: "token",
    profile: { name: "Novo.Usuario", instruments: [], vocals: [] } });
  const googlePhoto = "data:image/jpeg;base64,/9j/2Q==";
  assert.equal(response.account.profile.photo, googlePhoto);
  assert.equal(api.getPersonal("Novo.Usuario").profile.photo, googlePhoto);
  assert.equal(api.post({ action: "schedulePhotos", memberIds: [response.account.profile.id] }).photos[response.account.profile.id], googlePhoto);
  assert.equal(api.getPhotoFetches(), 1);
  const customPhoto = "data:image/jpeg;base64,QUJD";
  const changed = api.post({ action: "personalProfile", name: "Novo.Usuario", googleIdToken: "token",
    profile: { ...response.account.profile, photo: customPhoto }, expectedVersion: response.account.version });
  assert.equal(changed.profile.photo, customPhoto);
  assert.equal(api.post({ action: "googleLogin", idToken: "token" }).account.profile.photo, customPhoto);
  assert.equal(api.getPhotoFetches(), 1);
  const removed = api.post({ action: "personalProfile", name: "Novo.Usuario", googleIdToken: "token",
    profile: { ...changed.profile, photo: "" }, expectedVersion: changed.version });
  assert.equal(removed.profile.photoRemoved, true);
  const login = api.post({ action: "googleLogin", idToken: "token" });
  assert.equal(login.account.profile.photo, "");
  assert.equal(login.account.profile.photoRemoved, true);
  assert.equal(api.getPhotoFetches(), 1);
});

test("falha de importação da foto não impede login nem requisita endereços externos", () => {
  const api = service();
  api.setGooglePicture("https://example.test/nao-permitido");
  const registered = api.post({ action: "googleRegister", idToken: "token",
    profile: { name: "Novo.Usuario", instruments: [], vocals: [] } });
  assert.equal(registered.account.profile.name, "Novo.Usuario");
  assert.match(registered.photoWarning, /não foi possível importar/i);
  assert.equal(api.getPhotoFetches(), 0);
  api.setGooglePicture("https://lh3.googleusercontent.com/a/foto=s96-c");
  api.setPhotoStatus(503);
  const login = api.post({ action: "googleLogin", idToken: "token" });
  assert.equal(login.account.profile.name, "Novo.Usuario");
  assert.match(login.photoWarning, /não foi possível importar/i);
  assert.equal(api.getPhotoFetches(), 1);
});

test("foto Google de líder exige autenticação administrativa antes de alterar o perfil", () => {
  const api = service();
  const leader = { id: "leader", name: "Lider.Teste", role: "admin", instruments: ["Teclado"], vocals: [],
    email: "novo.usuario@gmail.com" };
  const created = api.post({ action: "personalProfile", name: leader.name, profile: leader,
    createOnly: true, password: "test-secret", googleIdToken: "token" });
  assert.equal(created.profile.role, "admin");
  api.setProperty("LEADER_NAME", leader.name);
  api.setGooglePicture("https://lh3.googleusercontent.com/a/foto=s96-c");
  const pending = api.post({ action: "googleLogin", idToken: "token" });
  assert.equal(pending.needsPhotoImport, true);
  assert.equal(api.getPhotoFetches(), 0);
  assert.match(api.post({ action: "googleLogin", idToken: "token", leaderToken: "invalid" }).error, /acesso exclusivo/i);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const complete = api.post({ action: "googleLogin", idToken: "token", leaderToken: token });
  assert.equal(complete.account.profile.photo, "data:image/jpeg;base64,/9j/2Q==");
  assert.equal(complete.needsPhotoImport, false);
  assert.equal(api.getPersonal(leader.name).profile.photo, complete.account.profile.photo);
});

test("importação solicitada restaura foto removida e preserva foto atual se Google falhar", () => {
  const api = service();
  const registered = api.post({ action: "googleRegister", idToken: "token",
    profile: { name: "Novo.Usuario", instruments: [], vocals: [], photo: "" } });
  const id = registered.account.profile.id;
  assert.equal(registered.account.profile.photoRemoved, true);
  api.setGooglePicture("https://lh3.googleusercontent.com/a/foto=s96-c");
  assert.match(api.post({ action: "googlePhotoImport", idToken: "token", profileId: "outro" }).error, /não corresponde/i);
  assert.equal(api.getPhotoFetches(), 0);
  const restored = api.post({ action: "googlePhotoImport", idToken: "token", profileId: id });
  assert.equal(restored.account.profile.photo, "data:image/jpeg;base64,/9j/2Q==");
  assert.equal(api.getPersonal("Novo.Usuario").profile.photoRemoved, undefined);
  assert.equal(api.getPersonal("Novo.Usuario").profile.photo, restored.account.profile.photo);
  api.setPhotoStatus(503);
  const failed = api.post({ action: "googlePhotoImport", idToken: "token", profileId: id });
  assert.match(failed.photoWarning, /não foi possível/i);
  assert.equal(api.getPersonal("Novo.Usuario").profile.photo, restored.account.profile.photo);
  api.setGooglePicture("");
  assert.match(api.post({ action: "googlePhotoImport", idToken: "token", profileId: id }).photoWarning, /não forneceu/i);
  assert.equal(api.getPersonal("Novo.Usuario").profile.photo, restored.account.profile.photo);
});

test("importação solicitada de liderança exige autorização administrativa", () => {
  const api = service();
  const leader = { id: "leader", name: "Lider.Teste", role: "admin", instruments: ["Teclado"], vocals: [],
    email: "novo.usuario@gmail.com", photo: "data:image/jpeg;base64,QUJD" };
  api.post({ action: "personalProfile", name: leader.name, profile: leader,
    createOnly: true, password: "test-secret", googleIdToken: "token" });
  api.setProperty("LEADER_NAME", leader.name);
  api.setGooglePicture("https://lh3.googleusercontent.com/a/foto=s96-c");
  assert.match(api.post({ action: "googlePhotoImport", idToken: "token", profileId: leader.id }).error, /acesso exclusivo/i);
  assert.equal(api.getPhotoFetches(), 0);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const imported = api.post({ action: "googlePhotoImport", idToken: "token", profileId: leader.id, leaderToken: token });
  assert.equal(imported.account.profile.photo, "data:image/jpeg;base64,/9j/2Q==");
});

test("migração de fotos não sobrescreve coluna ocupada da planilha", () => {
  const headers = ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)",
    "ID do perfil", "Repertórios (JSON)", "Ativo", "Avisos de votação (JSON)", "E-mail Google"];
  const api = service({}, [headers, ["Foto.Teste", "Foto.Teste", 1, "member", "[]", "[]", "membro", "{}", true, "[]", "", "dados existentes"]]);
  assert.match(api.getPersonal("Foto.Teste").error, /coluna 12/i);
  assert.equal(api.getUsersSheet()[1][11], "dados existentes");
});

test("planilha vazia cria automaticamente o líder inicial Gabriel.Rosa", () => {
  const api = service();
  api.setProperty("LEADER_NAME", "Gabriel.Rosa");
  api.setProperty("LEADER_ID", "ui-admin");
  const account = api.getPersonal("Gabriel.Rosa");
  assert.equal(account.profile.role, "admin");
  assert.equal(account.profile.id, "ui-admin");
  assert.deepEqual(account.profile.instruments, ["Guitarra", "Violão"]);
  assert.deepEqual(account.profile.vocals, ["Melodia"]);
  assert.equal(api.getPersonal("Gabriel.Rosa").profile.name, "Gabriel.Rosa");
});

test("líder cria usuário completo como membro, sublíder ou líder", () => {
  const api = service();
  const leader = { name: "Gabriel.Rosa", id: "ui-admin", role: "admin", instruments: ["Guitarra"], vocals: ["Melodia"] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.setProperty("LEADER_NAME", leader.name);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const created = api.post({
    action: "adminCreateUser",
    actor: leader.name,
    leaderToken: token,
    profile: {
      name: "Ana.Silva",
      email: "ana.silva@gmail.com",
      role: "member",
      instruments: ["Violão"],
      vocals: ["Melodia"]
    }
  });
  assert.equal(created.user.profile.name, "Ana.Silva");
  assert.equal(created.user.profile.email, "ana.silva@gmail.com");
  assert.equal(created.user.profile.role, "member");
  assert.deepEqual(created.user.profile.instruments, ["Violão"]);
  assert.deepEqual(created.user.profile.vocals, ["Melodia"]);
  const subleaderToken = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const subleader = api.post({
    action: "adminCreateUser",
    actor: leader.name,
    leaderToken: subleaderToken,
    profile: { name: "Bia.Souza", email: "bia.souza@gmail.com", role: "subleader", instruments: ["Teclado"], vocals: [] }
  });
  assert.equal(subleader.user.profile.role, "subleader");
  const subprofile = api.post({
    action: "adminCreateUser",
    actor: leader.name,
    leaderToken: subleaderToken,
    profile: { name: "Caio.Lima", email: "caio.lima@gmail.com", role: "admin", instruments: ["Baixo"], vocals: [] }
  });
  assert.equal(subprofile.user.profile.role, "admin");
});

test("líder envia convites somente aos e-mails informados", () => {
  const api = service();
  const leader = { name: "Gabriel.Rosa", id: "ui-admin", role: "admin", instruments: ["Teclado"], vocals: [] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.setProperty("LEADER_NAME", leader.name);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const sent = api.post({
    action: "adminSendInvites",
    actor: leader.name,
    leaderToken: token,
    emails: "gabriel030203.GB@gmail.com, danisalles622@gmail.com\ndanisalles622@gmail.com"
  });
  assert.equal(sent.sentCount, 2);
  assert.deepEqual(sent.emails, ["gabriel030203.gb@gmail.com", "danisalles622@gmail.com"]);
});

test("limpeza completa preserva apenas o líder sem criar convites", () => {
  const api = service();
  const leader = { name: "Gabriel.Rosa", id: "ui-admin", role: "admin", instruments: ["Guitarra", "Violão"], vocals: ["Melodia"] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.post({ action: "personalProfile", name: "Outro.Membro", createOnly: true,
    profile: { id: "outro", name: "Outro.Membro", role: "member", instruments: ["Baixo"], vocals: [] } });
  api.setProperty("LEADER_NAME", leader.name);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const reset = api.post({ action: "adminResetAccounts", actor: leader.name, leaderToken: token, emails: "" });
  assert.equal(reset.pendingCount, 0);
  assert.equal(api.getPersonal("Outro.Membro").profile, null);
  assert.equal(api.getPersonal("Gabriel.Rosa").profile.role, "admin");
});

test("reset preserva o líder e cria convites pendentes pelos e-mails", () => {
  const api = service();
  const leader = { name: "Gabriel.Rosa", id: "ui-admin", role: "admin", instruments: ["Teclado"], vocals: [] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.setProperty("LEADER_NAME", leader.name);
  const token = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  const reset = api.post({
    action: "adminResetAccounts",
    actor: leader.name,
    leaderToken: token,
    emails: "ana.silva@gmail.com, joao.souza@outlook.com\nana.silva@gmail.com"
  });
  assert.equal(reset.pendingCount, 2);
  const personal = api.getPersonal("gabriel.rosa");
  assert.equal(personal.profile.role, "admin");
  assert.equal(api.getPersonal("ana.silva.pendente").profile, null);
  assert.equal(api.get().members.length, 1);
  assert.equal(api.get().members[0].name, "Gabriel.Rosa");
});

test("migração preserva cargos existentes e líderes autenticados podem nomear outros líderes", () => {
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
  assert.match(api.post({ action: "adminListUsers", actor: former.name }).error, /senha/i);
  const subToken = api.post({ action: "leaderLogin", name: former.name, password: "test-secret" }).token;
  const asSub = { actor: former.name, leaderToken: subToken };
  assert.equal(api.post({ action: "adminListUsers", ...asSub }).users.length, 3);
  const createdBySub = api.post({ action: "adminCreateUser", ...asSub,
    profile: { name: "Nova.Pessoa", email: "nova.pessoa@gmail.com", role: "member", instruments: ["Teclado"], vocals: [] } });
  assert.equal(createdBySub.user.profile.role, "member");
  assert.match(api.post({ action: "adminUpdateUser", ...asSub, name: member.name, expectedVersion: 1,
    profile: { ...member, role: "subleader" } }).error, /exclusivo do líder/);
  const promoted = api.post({ action: "adminUpdateUser", ...asLeader, name: member.name, expectedVersion: 1,
    profile: { ...member, role: "admin" } });
  assert.equal(promoted.user.profile.role, "admin");
  assert.equal(api.getPersonal(member.name).profile.role, "admin");
  const otherToken = api.post({ action: "leaderLogin", name: member.name, password: "test-secret" }).token;
  assert.equal(api.post({ action: "adminListUsers", actor: member.name, leaderToken: otherToken }).users.length, 4);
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
    profile: { ...profile, id: "other", name: "Pessoa.Dois", role: "subleader" } }).error, /Senha/);
  const result = api.post({ action: "adminCreateUser", actor: leader.name, leaderToken: token,
    profile: { name: "Pessoa.Dois", email: "pessoa.dois@gmail.com", role: "admin", instruments: ["Baixo"], vocals: [] } });
  assert.equal(result.user.profile.role, "admin");
  assert.match(api.post({ action: "adminCreateUser", actor: leader.name, leaderToken: token,
    profile: { name: profile.name, email: "pessoa.um@gmail.com", instruments: ["Baixo"], vocals: [] } }).error, /Já existe/);
});

test("alteração de cargo no perfil exige senha, protege líder inicial e preserva repertório", () => {
  const api = service();
  const leader = { id: "leader", name: "Lider.Um", role: "admin", instruments: ["Teclado"], vocals: [] };
  const member = { id: "member", name: "Pessoa.Um", role: "member", instruments: ["Violão"], vocals: [] };
  api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" });
  api.setProperty("LEADER_NAME", leader.name);
  api.post({ action: "personalProfile", name: member.name, profile: member, createOnly: true });
  api.post({ action: "personalSet", name: member.name, date: "2026-12-13", session: "morning",
    entry: { id: "musica", transpose: 0, capo: 0 } });
  const request = { action: "personalProfile", name: member.name, expectedVersion: 2, profile: { ...member, role: "subleader" } };
  assert.match(api.post({ ...request, password: "errada" }).error, /Senha/);
  assert.equal(api.getPersonal(member.name).profile.role, "member");
  const promoted = api.post({ ...request, password: "test-secret" });
  assert.equal(promoted.profile.id, member.id);
  assert.equal(promoted.profile.role, "subleader");
  assert.equal(promoted.repertoires["2026-12-13"].morning.length, 1);
  assert.match(api.post({ action: "leaderLogin", name: member.name, password: "errada" }).error, /Senha/);
  assert.match(api.post({ action: "adminGetPlanning", actor: member.name }).error, /senha/i);
  const subToken = api.post({ action: "leaderLogin", name: member.name, password: "test-secret" }).token;
  assert.ok(api.post({ action: "adminGetPlanning", actor: member.name, leaderToken: subToken }).periods);
  assert.match(api.post({ action: "personalProfile", name: member.name, expectedVersion: promoted.version,
    profile: { ...member, role: "admin" }, password: "test-secret" }).error, /senha/i);
  const promotedAgain = api.post({ action: "personalProfile", name: member.name, expectedVersion: promoted.version,
    profile: { ...member, role: "admin" }, password: "test-secret", leaderToken: subToken });
  assert.equal(promotedAgain.profile.role, "admin");
  assert.match(api.post({ ...request, password: "test-secret", leaderToken: subToken }).error, /mudou/);
  const leaderToken = api.post({ action: "leaderLogin", name: leader.name, password: "test-secret" }).token;
  assert.match(api.post({ action: "personalProfile", name: leader.name, expectedVersion: 1,
    profile: { ...leader, role: "member" }, password: "test-secret", leaderToken }).error, /líder configurado/);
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
  assert.match(api.post({ action: "personalSet", name: "Pessoa", date: "2026-02-30", session: "morning", entry }).error, /inválido/);
  assert.match(api.post({ action: "personalSet", name: "Pessoa", date, session: "morning", entry: { ...entry, capo: 13 } }).error, /inválida/);
  assert.deepEqual(api.get().repertoires, {});
});

test("cópia de repertório compartilhado anterior não sobrescreve ajustes pessoais", () => {
  const api = service();
  const date = "2026-12-13";
  const shared = { id: "musica", transpose: 0, capo: 0 };
  const initial = api.get();
  initial.morningEnabled = true;
  initial.periods["2026-12"] = { start: "2026-12-01", end: "2026-12-05", locked: true, votingClosed: true };
  assert.ok(!api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial }).error);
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

test("criar ou promover líder exige senha e mantém IDs e repertórios", () => {
  const api = service();
  const member = { id: "membro", name: "Pessoa.Um", role: "member", instruments: ["Teclado"], vocals: [] };
  const leader = { ...member, id: "lider", name: "Lider.Um", role: "admin" };
  assert.match(api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true }).error, /Senha/);
  assert.equal(api.post({ action: "personalProfile", name: leader.name, profile: leader, createOnly: true, password: "test-secret" }).profile.role, "admin");
  const created = api.post({ action: "personalProfile", name: member.name, profile: member, createOnly: true });
  assert.match(api.post({ action: "personalProfile", name: member.name, profile: { ...member, role: "admin" },
    expectedVersion: created.version }).error, /Senha/);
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
  initial.rehearsalTimes["2026-12-24"] = { morning: "08:30", evening: "" };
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
  assert.equal(api.getUsersSheet()[0][9], "Avisos de votação (JSON)");
});

test("aviso de votação é sincronizado por conta e preservado nas edições posteriores", () => {
  const headers = ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)", "ID do perfil", "Repertórios (JSON)", "Ativo"];
  const rows = [headers, ["Ana.Silva", "Ana.Silva", 3, "member", '["Violão"]', "[]", "ana", "{}", true],
    ["Bia.Silva", "Bia.Silva", 2, "member", '["Teclado"]', "[]", "bia", "{}", true]];
  const schedule = { periods: { "2026-12": { start: "2026-11-25", end: "2026-12-05", locked: false, votingClosed: false },
    "2027-01": { start: "2026-12-02", end: "2026-12-05", locked: false, votingClosed: false } } };
  const api = service({ "escala.json": JSON.stringify(schedule) }, rows);
  assert.deepEqual(api.getPersonal("Ana.Silva").votingPromptMonths, []);
  assert.equal(api.getUsersSheet()[0][9], "Avisos de votação (JSON)");
  assert.match(api.post({ action: "personalVotingPrompt", name: "Ana.Silva", memberId: "bia", month: "2026-12" }).error, /Cadastro/);
  assert.match(api.post({ action: "personalVotingPrompt", name: "Ana.Silva", memberId: "ana", month: "2027-01" }).error, /não está aberta/);
  const response = api.post({ action: "personalVotingPrompt", name: "Ana.Silva", memberId: "ana", month: "2026-12" });
  assert.deepEqual(response.votingPromptMonths, ["2026-12"]);
  assert.deepEqual(api.getPersonal("Ana.Silva").votingPromptMonths, ["2026-12"]);
  assert.deepEqual(api.getPersonal("Bia.Silva").votingPromptMonths, []);
  const again = api.post({ action: "personalVotingPrompt", name: "Ana.Silva", memberId: "ana", month: "2026-12" });
  assert.deepEqual(again.votingPromptMonths, ["2026-12"]);
  api.post({ action: "personalSet", name: "Ana.Silva", date: "2026-12-06", session: "morning",
    entry: { id: "musica", transpose: 0, capo: 0 } });
  const beforeRename = api.getPersonal("Ana.Silva");
  const renamed = api.post({ action: "personalRename", oldName: "Ana.Silva", name: "Ana.Teste",
    expectedVersion: beforeRename.version, profile: { ...beforeRename.profile, name: "Ana.Teste" } });
  assert.deepEqual(renamed.votingPromptMonths, ["2026-12"]);
  assert.deepEqual(api.getPersonal("Ana.Teste").votingPromptMonths, ["2026-12"]);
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
  initialSchedule.rehearsalTimes["2026-12-13"] = { morning: "08:30", evening: "17:20" };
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
  assert.deepEqual(JSON.parse(api.getLegacy("escala.json")).assignments["2026-12-13"], []);
  assert.equal(api.getPersonal("Maria.Silva").active, false);
  assert.equal(api.getPersonal("Maria.Silva").repertoires["2026-12-13"].morning.length, 1);
  assert.match(api.post({ action: "register", member: { ...profile, name: "Maria.Silva" } }).error, /desativado/);

  const reactivated = api.post({ action: "adminSetUserActive", password: "test-secret", name: "Maria.Silva",
    expectedVersion: deactivated.user.version, active: true });
  assert.equal(reactivated.user.active, true);
  assert.equal(api.post({ action: "register", member: { ...profile, name: "Maria.Silva", instruments: ["Baixo"] } }).members.length, 1);
});

test("flauta e guitarra base podem ser salvas no perfil e na equipe", () => {
  const api = service();
  const newRoles = { id: "novas-funcoes", name: "Pessoa.Nova", instruments: ["Flauta", "Guitarra base"], vocals: ["Melodia"] };
  const registered = api.post({ action: "register", member: newRoles });
  assert.deepEqual(registered.members[0].instruments, ["Flauta", "Guitarra base"]);
  const created = api.post({ action: "personalProfile", name: newRoles.name, createOnly: true,
    profile: { ...newRoles, role: "member" } });
  assert.deepEqual(created.profile.instruments, ["Flauta", "Guitarra base"]);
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
  assert.deepEqual(saved.repertoires["2026-12-06"], initial.repertoires["2026-12-06"]);
  assert.equal(api.get().repertoires["2026-12-06"], undefined);
  delete saved.repertoires;
  const oldClient = api.post({ action: "save", password: "test-secret", expectedVersion: saved.version, schedule: saved });
  assert.deepEqual(oldClient.repertoires["2026-12-06"], initial.repertoires["2026-12-06"]);
  oldClient.repertoires["2026-02-30"] = { morning: [], evening: [] };
  assert.match(api.post({ action: "save", password: "test-secret", expectedVersion: oldClient.version, schedule: oldClient }).error, /Data de repertório/);
  assert.equal(api.get().version, oldClient.version);
});

test("membros adicionam músicas sem senha, sem sobrescrever outras entradas ou a escala", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: ["Baixo"], vocal: "" } });
  const entry = { id: "musica", transpose: 2, capo: 3 };
  const added = api.post({ action: "addRepertoire", date: "2026-12-06", session: "morning", entry });
  assert.equal(added.version, initial.version + 1);
  assert.equal(added.repertoires["2026-12-06"], undefined);
  assert.deepEqual(added.members, initial.members);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-06", session: "morning", entry: { ...entry, capo: 5 } }).error, /já está/);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-07", session: "morning", entry }).error, /inválida/);
  assert.match(api.post({ action: "addRepertoire", date: "2026-12-06", session: "evening", entry: { ...entry, capo: 13 } }).error, /inválida/);
  assert.deepEqual(api.get(), added);
  const otherTurn = api.post({ action: "addRepertoire", date: "2026-12-06", session: "evening", entry });
  assert.equal(otherTurn.repertoires["2026-12-06"], undefined);
  assert.deepEqual(JSON.parse(api.getLegacy("escala.json")).repertoires["2026-12-06"].evening, [entry]);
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
  initial.rehearsalTimes["2026-12-03"] = { morning: "08:30", evening: "" };
  api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial });
  assert.match(api.post({ action: "availability", memberId: "one", date: "2026-12-02", available: true }).error, /não cadastrada/);
  const voted = api.post({ action: "availability", memberId: "one", date: "2026-12-03", available: true });
  assert.deepEqual(voted.availability.one, ["2026-12-03"]);
  voted.periods["2026-12"].locked = true;
  voted.periods["2026-12"].votingClosed = true;
  api.post({ action: "save", password: "test-secret", expectedVersion: voted.version, schedule: voted });
  assert.match(api.post({ action: "availability", memberId: "one", date: "2026-12-03", available: false }).error, /fechado/);
});

test("prorrogar prazo vencido permite votar sem apagar votos anteriores", () => {
  const api = service();
  const initial = api.post({ action: "register", member: { id: "one", name: "Pessoa.Um", instruments: ["Teclado"], vocals: [] } });
  initial.morningEnabled = true;
  initial.periods["2026-12"] = { start: "2026-11-25", end: "2026-11-30", locked: false, votingClosed: false };
  initial.availabilityBySession.one = { morning: ["2026-12-06"], evening: [] };
  const expired = api.post({ action: "save", password: "test-secret", expectedVersion: initial.version, schedule: initial });
  assert.match(api.post({ action: "availabilitySession", memberId: "one", date: "2026-12-13", session: "morning", available: true }).error, /fechado/);
  expired.periods["2026-12"].end = "2026-12-05";
  const extended = api.post({ action: "save", password: "test-secret", expectedVersion: expired.version, schedule: expired });
  const voted = api.post({ action: "availabilitySession", memberId: "one", date: "2026-12-13", session: "morning", available: true });
  assert.deepEqual(voted.availabilityBySession.one.morning, ["2026-12-06", "2026-12-13"]);
  assert.equal(extended.periods["2026-12"].end, "2026-12-05");
});

function planningService(schedule, includeMembers = false) {
  const rows = [
    ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)", "ID do perfil", "Repertórios (JSON)", "Ativo"],
    ["Lider.Um", "Lider.Um", 1, "admin", '["Teclado"]', "[]", "leader", "{}", true]
  ];
  if (includeMembers) schedule.members.forEach(member => rows.push([
    member.name, member.name, 1, "member", JSON.stringify(member.instruments), JSON.stringify(member.vocals), member.id, "{}", true
  ]));
  const api = service({ "escala.json": JSON.stringify(schedule) }, rows);
  api.setProperty("LEADER_NAME", "Lider.Um");
  const token = api.post({ action: "leaderLogin", name: "Lider.Um", password: "test-secret" }).token;
  assert.ok(token);
  return { api, manager: { actor: "Lider.Um", leaderToken: token } };
}

function planningFixture() {
  return {
    version: 4,
    members: [
      { id: "one", name: "Pessoa.Um", instruments: ["Flauta"], vocals: ["Melodia"] },
      { id: "two", name: "Pessoa.Dois", instruments: ["Baixo"], vocals: [] }
    ],
    dates: ["2026-12-03"],
    rehearsalTimes: { "2026-12-03": { morning: "08:30", evening: "17:20" } },
    periods: {
      "2026-12": { start: "2026-12-01", end: "2026-12-05", locked: false, votingClosed: false },
      "2027-01": { start: "2026-12-01", end: "2026-12-05", locked: true }
    },
    availability: { one: ["2026-12-03"], two: ["2026-12-06"] },
    availabilityBySession: { two: { morning: ["2026-12-06"], evening: [] } },
    assignments: { "2026-12-06": ["one"], "2027-01-03": ["two"] },
    occupations: {
      "2026-12-06": { morning: [{ memberId: "one", instrument: "Flauta", vocal: "Melodia" }], evening: [] },
      "2027-01-03": { morning: [{ memberId: "two", instrument: "Baixo", vocal: "" }], evening: [] }
    },
    sharedSongs: {
      "2026-12-06": { morning: ["unpublished", "both"], evening: [] },
      "2027-01-03": { morning: ["published", "both"], evening: [] }
    },
    songLinks: {
      unpublished: { youtube: "https://example.com/private", slides: "" },
      published: { youtube: "https://example.com/published", slides: "" },
      both: { youtube: "", slides: "https://example.com/slides" },
      unused: { youtube: "https://example.com/unused", slides: "" }
    }
  };
}

test("configuração global protege meses anteriores, dados desativados e datas especiais", () => {
  const { api, manager } = planningService(planningFixture(), true);
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule });
  let full = api.post({ action: "adminGetPlanning", ...manager });
  full.periods["2027-02"] = { start: "2026-12-01", end: "2026-12-05", locked: false, votingClosed: false, followMorningSetting: false };
  full.dates.push("2027-02-04");
  full.rehearsalTimes["2027-02-04"] = { morning: "09:00", evening: "" };
  full = save(full);
  assert.equal(full.periods["2026-12"].followMorningSetting, false);
  assert.equal(full.periods["2027-02"].followMorningSetting, true);
  const vote = (date, session) => api.post({ action: "availabilitySession", memberId: "one", date, session, available: true });
  assert.ok(!vote("2026-12-06", "morning").error);
  assert.match(vote("2027-02-07", "morning").error, /não está ativo/);
  assert.ok(!vote("2027-02-07", "evening").error);
  assert.ok(!vote("2027-02-04", "morning").error);
  full = api.post({ action: "adminGetPlanning", ...manager });
  full.morningEnabled = true;
  full = save(full);
  assert.ok(!vote("2027-02-07", "morning").error);
  const entry = { id: "pessoal", transpose: 1, capo: 0 };
  assert.ok(!api.post({ action: "personalSet", name: "Pessoa.Um", date: "2027-02-07", session: "morning", entry }).error);
  full = api.post({ action: "adminGetPlanning", ...manager });
  full.occupations["2027-02-07"] = { morning: [{ memberId: "one", instrument: "Flauta", vocal: "" }], evening: [] };
  full.sharedSongs["2027-02-07"] = { morning: ["outra"], evening: [] };
  full = save(full);
  full.morningEnabled = false;
  full = save(full);
  assert.equal(full.occupations["2027-02-07"].morning.length, 1);
  const modified = structuredClone(full);
  modified.occupations["2027-02-07"].morning = [];
  assert.match(save(modified).error, /turno desativado/);
  const changedVote = structuredClone(full);
  changedVote.availabilityBySession.one.morning = changedVote.availabilityBySession.one.morning.filter(date => date !== "2027-02-07");
  assert.match(save(changedVote).error, /turno desativado/);
  delete full.morningEnabled;
  delete full.periods["2027-02"].followMorningSetting;
  full = save(full);
  assert.equal(full.morningEnabled, false);
  assert.equal(full.periods["2027-02"].followMorningSetting, true);
  full.periods["2027-02"].votingClosed = true;
  full.periods["2027-02"].locked = true;
  full = save(full);
  assert.deepEqual(api.getPersonal("Pessoa.Um").repertoires["2027-02-07"].morning, [entry]);
  full.morningEnabled = true;
  assert.match(save(full).error, /Reabra os planejamentos/);
  full.morningEnabled = false;
  full.periods["2027-02"].locked = false;
  full = save(full);
  full.morningEnabled = true;
  full = save(full);
  full.periods["2027-02"].locked = true;
  full = save(full);
  assert.equal(full.periods["2027-02"].locked, true);
  assert.deepEqual(api.getPersonal("Pessoa.Um").repertoires["2027-02-07"].morning, [{ id: "outra", transpose: 0, capo: 0 }]);
});

test("sublíder não pode alterar a configuração global da manhã", () => {
  const { api, manager } = planningService(planningFixture(), true);
  const member = api.getPersonal("Pessoa.Dois");
  assert.equal(api.post({ action: "adminUpdateUser", ...manager, name: "Pessoa.Dois", expectedVersion: member.version,
    profile: { ...member.profile, role: "subleader" } }).user.profile.role, "subleader");
  const leaderToken = api.post({ action: "leaderLogin", name: "Pessoa.Dois", password: "test-secret" }).token;
  const asSub = { actor: "Pessoa.Dois", leaderToken };
  const full = api.post({ action: "adminGetPlanning", ...asSub });
  full.morningEnabled = true;
  assert.match(api.post({ action: "save", ...asSub, expectedVersion: full.version, schedule: full }).error, /exclusivo do líder/);
});

test("aviso da liderança exige autenticação e não altera votos ou reaparece ao reabrir", () => {
  const { api, manager } = planningService(planningFixture(), true);
  const before = api.post({ action: "adminGetPlanning", ...manager });
  assert.ok(api.post({ action: "personalVotingPrompt", name: "Lider.Um", memberId: "leader", month: "2026-12" }).error);
  const result = api.post({ action: "personalVotingPrompt", name: "Lider.Um", memberId: "leader", month: "2026-12", ...manager });
  assert.deepEqual(result.votingPromptMonths, ["2026-12"]);
  const after = api.post({ action: "adminGetPlanning", ...manager });
  assert.deepEqual(after.availabilityBySession, before.availabilityBySession);
  after.periods["2026-12"].votingClosed = true;
  const closed = api.post({ action: "save", ...manager, expectedVersion: after.version, schedule: after });
  assert.match(api.post({ action: "personalVotingPrompt", name: "Lider.Um", memberId: "leader", month: "2026-12", ...manager }).error, /não está aberta/);
  closed.periods["2026-12"].votingClosed = false;
  api.post({ action: "save", ...manager, expectedVersion: closed.version, schedule: closed });
  assert.deepEqual(api.getPersonal("Lider.Um").votingPromptMonths, ["2026-12"]);
});

test("tons compartilhados são separados por data e turno, protegidos até publicar e preservados em clientes antigos", () => {
  const fixture = planningFixture();
  fixture.sharedSongs["2026-12-03"] = { morning: ["both"], evening: ["both"] };
  fixture.sharedSongTransposes = {
    "2026-12-03": { morning: { both: 2 }, evening: { both: 5 } },
    "2027-01-03": { morning: { published: 7 }, evening: {} }
  };
  const { api, manager } = planningService(fixture);
  const publicView = api.get();
  assert.equal(publicView.sharedSongTransposes["2026-12-03"], undefined);
  assert.equal(publicView.sharedSongTransposes["2027-01-03"].morning.published, 7);
  let full = api.post({ action: "adminGetPlanning", ...manager });
  assert.equal(full.sharedSongTransposes["2026-12-03"].morning.both, 2);
  assert.equal(full.sharedSongTransposes["2026-12-03"].evening.both, 5);
  for (const bad of [-1, 12, 1.5, "2", null]) {
    const invalid = structuredClone(full);
    invalid.sharedSongTransposes["2026-12-03"].morning.both = bad;
    assert.match(api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: invalid }).error, /Tom de música inválido/);
  }
  const old = structuredClone(full);
  delete old.sharedSongTransposes;
  full = api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: old });
  assert.equal(full.sharedSongTransposes["2026-12-03"].morning.both, 2);
  full.sharedSongs["2026-12-03"].morning = [];
  full = api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: full });
  assert.equal(full.sharedSongTransposes["2026-12-03"].morning.both, undefined);
  assert.equal(full.sharedSongTransposes["2026-12-03"].evening.both, 5);
});

test("votos independentes por turno coexistem com legado e respeitam o fechamento", () => {
  const { api, manager } = planningService(planningFixture());
  const vote = (date, session, available) => api.post({ action: "availabilitySession", memberId: "one", date, session, available });
  assert.match(vote("2026-12-02", "morning", true).error, /não cadastrada/);
  assert.match(vote("2026-12-03", "noite", true).error, /Turno/);
  assert.match(vote("2026-12-03", "morning", "true").error, /inválida/);
  assert.deepEqual(vote("2026-12-03", "morning", true).availabilityBySession.one, { morning: ["2026-12-03"], evening: [] });
  assert.deepEqual(vote("2026-12-03", "evening", true).availabilityBySession.one, { morning: ["2026-12-03"], evening: ["2026-12-03"] });
  const removed = vote("2026-12-03", "morning", false);
  assert.deepEqual(removed.availabilityBySession.one, { morning: [], evening: ["2026-12-03"] });
  assert.deepEqual(removed.availability.one, ["2026-12-03"]);
  const full = api.post({ action: "adminGetPlanning", ...manager });
  assert.deepEqual(full.availability.two, ["2026-12-06"]);
  assert.deepEqual(full.availabilityBySession.two, { morning: ["2026-12-06"], evening: [] });
  full.periods["2026-12"].votingClosed = true;
  assert.ok(!api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: full }).error);
  assert.match(vote("2026-12-03", "evening", false).error, /fechado/);
  assert.match(api.post({ action: "availability", memberId: "one", date: "2026-12-03", available: false }).error, /fechado/);
  assert.match(vote("2027-01-03", "morning", true).error, /fechado/);
});

test("visão pública e respostas de escrita ocultam votos e planejamento não publicado", () => {
  const fixture = planningFixture();
  fixture.repertoires = {
    "2026-12-06": { morning: [{ id: "privada", transpose: 0, capo: 0 }], evening: [] },
    "2027-01-03": { morning: [{ id: "publicada", transpose: 0, capo: 0 }], evening: [] }
  };
  const { api, manager } = planningService(fixture);
  const assertMask = (view, own) => {
    assert.deepEqual(Object.keys(view.availability), own ? [own] : []);
    assert.deepEqual(Object.keys(view.availabilityBySession), own === "two" ? ["two"] : []);
    assert.deepEqual(Object.keys(view.assignments), ["2027-01-03"]);
    assert.deepEqual(Object.keys(view.occupations), ["2027-01-03"]);
    assert.deepEqual(Object.keys(view.sharedSongs), ["2027-01-03"]);
    assert.deepEqual(Object.keys(view.repertoires), ["2027-01-03"]);
    assert.deepEqual(Object.keys(view.songLinks).sort(), ["both", "published"]);
    assert.equal(view.periods["2027-01"].votingClosed, true);
    assert.ok(Number.isSafeInteger(view.version));
  };
  assertMask(api.get(), null);
  assertMask(api.get("two"), "two");
  assertMask(api.post({ action: "register", member: planningFixture().members[1] }), "two");
  assertMask(api.post({ action: "availability", memberId: "two", date: "2026-12-06", available: true }), "two");
  assertMask(api.post({ action: "availabilitySession", memberId: "two", date: "2026-12-06", session: "morning", available: true }), "two");
  assertMask(api.post({ action: "addRepertoire", date: "2026-12-06", session: "morning",
    entry: { id: "another", transpose: 0, capo: 0 } }), null);
  assert.match(api.post({ action: "adminGetPlanning" }).error, /nome|Nome|líder/i);
  assert.match(api.post({ action: "availability", actor: "Pessoa.Dois", memberId: "two", date: "2026-12-06", available: true }).error, /líder|sublíder/i);
  const full = api.post({ action: "availabilitySession", ...manager, memberId: "one", date: "2026-12-06", session: "evening", available: true });
  assert.deepEqual(Object.keys(full.availability).sort(), ["one", "two"]);
  assert.ok(full.occupations["2026-12-06"]);
  assert.ok(full.songLinks.unpublished);
});

test("clientes antigos preservam planejamento e votação, com remoção de membros e datas reais", () => {
  const fixture = planningFixture();
  fixture.availabilityBySession.one = { morning: ["2026-12-03"], evening: ["2026-12-03"] };
  fixture.occupations["2026-12-03"] = { morning: [{ memberId: "one", instrument: "Flauta", vocal: "Melodia" }], evening: [] };
  fixture.sharedSongs["2026-12-03"] = { morning: ["both"], evening: [] };
  const { api, manager } = planningService(fixture);
  const old = api.post({ action: "adminGetPlanning", ...manager });
  for (const field of ["availabilityBySession", "occupations", "sharedSongs", "songLinks"]) delete old[field];
  for (const period of Object.values(old.periods)) delete period.votingClosed;
  let saved = api.post({ action: "save", ...manager, expectedVersion: old.version, schedule: old });
  assert.equal(saved.periods["2027-01"].votingClosed, true);
  assert.equal(saved.periods["2026-12"].votingClosed, false);
  assert.deepEqual(saved.availabilityBySession.one, fixture.availabilityBySession.one);
  assert.deepEqual(saved.songLinks, fixture.songLinks);
  saved.members = saved.members.filter(member => member.id !== "two");
  saved.dates = [];
  saved = api.post({ action: "save", ...manager, expectedVersion: saved.version, schedule: saved });
  assert.deepEqual(saved.availability.one, []);
  assert.deepEqual(saved.availabilityBySession.one, { morning: [], evening: [] });
  assert.equal(saved.availabilityBySession.two, undefined);
  assert.equal(saved.occupations["2026-12-03"], undefined);
  assert.equal(saved.sharedSongs["2026-12-03"], undefined);
  assert.deepEqual(saved.occupations["2027-01-03"].morning, []);
  assert.deepEqual(saved.songLinks.both, fixture.songLinks.both);
});

test("cliente antigo salvando visão pública não apaga votos alheios nem escala oculta", () => {
  const { api, manager } = planningService(planningFixture());
  const old = api.get("one");
  for (const field of ["availabilityBySession", "occupations", "sharedSongs", "songLinks"]) delete old[field];
  for (const period of Object.values(old.periods)) delete period.votingClosed;
  const saved = api.post({ action: "save", ...manager, expectedVersion: old.version, schedule: old });
  assert.deepEqual(saved.availability.two, ["2026-12-06"]);
  assert.deepEqual(saved.assignments["2026-12-06"], ["one"]);
  assert.deepEqual(saved.occupations["2026-12-06"].morning, [{ memberId: "one", instrument: "Flauta", vocal: "Melodia" }]);
});

test("publicação exige fechamento explícito e permite reabrir período publicado", () => {
  const { api, manager } = planningService(planningFixture(), true);
  let full = api.post({ action: "adminGetPlanning", ...manager });
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule });
  full.periods["2026-12"].locked = true;
  assert.match(save(full).error, /Encerre/);
  delete full.periods["2026-12"].votingClosed;
  assert.match(save(full).error, /Encerre/);
  full.periods["2026-12"].votingClosed = true;
  full = save(full);
  assert.ok(full.assignments["2026-12-06"]);
  assert.ok(api.get().occupations["2026-12-06"]);
  full.periods["2026-12"].locked = false;
  full.periods["2026-12"].votingClosed = false;
  full = save(full);
  assert.equal(full.periods["2026-12"].votingClosed, false);
  assert.ok(!api.post({ action: "availabilitySession", memberId: "one", date: "2026-12-06", session: "morning", available: true }).error);
});

test("publicar substitui o repertório dos escalados por data e turno, inclusive em data especial", () => {
  const fixture = planningFixture();
  fixture.occupations["2026-12-03"] = {
    morning: [{ memberId: "one", instrument: "Flauta", vocal: "Melodia" }],
    evening: [{ memberId: "two", instrument: "Baixo", vocal: "" }]
  };
  fixture.sharedSongs["2026-12-03"] = { morning: ["both"], evening: [] };
  fixture.sharedSongTransposes = { "2026-12-03": { morning: { both: 5 }, evening: {} } };
  const { api, manager } = planningService(fixture, true);
  const original = { id: "pessoal", transpose: 2, capo: 3 };
  for (const [name, date, session] of [
    ["Pessoa.Um", "2026-12-03", "morning"], ["Pessoa.Um", "2026-12-03", "evening"],
    ["Pessoa.Dois", "2026-12-03", "evening"], ["Pessoa.Um", "2026-12-13", "morning"]
  ]) {
    assert.ok(!api.post({ action: "personalSet", name, date, session, entry: original }).error);
  }
  let full = api.post({ action: "adminGetPlanning", ...manager });
  full.periods["2026-12"].votingClosed = true;
  full.periods["2026-12"].locked = true;
  full = api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: full });
  assert.ok(!full.error, full.error);
  const first = api.getPersonal("Pessoa.Um").repertoires;
  const second = api.getPersonal("Pessoa.Dois").repertoires;
  assert.deepEqual(first["2026-12-03"].morning, [{ id: "both", transpose: 5, capo: 0 }]);
  assert.deepEqual(first["2026-12-03"].evening, [original]);
  assert.deepEqual(first["2026-12-13"].morning, [original]);
  assert.deepEqual(second["2026-12-03"].evening, []);
});

test("publicação não altera escala nem repertórios quando falta cadastro de integrante", () => {
  const { api, manager } = planningService(planningFixture());
  const before = api.post({ action: "adminGetPlanning", ...manager });
  const next = structuredClone(before);
  next.periods["2026-12"].votingClosed = true;
  next.periods["2026-12"].locked = true;
  assert.match(api.post({ action: "save", ...manager, expectedVersion: before.version, schedule: next }).error, /cadastro ativo/);
  const after = api.post({ action: "adminGetPlanning", ...manager });
  assert.equal(after.version, before.version);
  assert.equal(after.periods["2026-12"].locked, false);
});

test("falha ao gravar escala restaura os repertórios pessoais anteriores", () => {
  const { api, manager } = planningService(planningFixture(), true);
  const entry = { id: "pessoal", transpose: 2, capo: 3 };
  api.post({ action: "personalSet", name: "Pessoa.Um", date: "2026-12-06", session: "morning", entry });
  const before = api.getPersonal("Pessoa.Um");
  const schedule = api.post({ action: "adminGetPlanning", ...manager });
  schedule.periods["2026-12"].votingClosed = true;
  schedule.periods["2026-12"].locked = true;
  api.failNextScheduleWrite();
  assert.match(api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule }).error, /repertórios foram restaurados/);
  assert.deepEqual(api.getPersonal("Pessoa.Um"), before);
  assert.equal(api.post({ action: "adminGetPlanning", ...manager }).periods["2026-12"].locked, false);
});

test("ocupações e links aceitam funções combinadas e rejeitam dados inválidos explicitamente", () => {
  const { api, manager } = planningService(planningFixture());
  const full = api.post({ action: "adminGetPlanning", ...manager });
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: full.version, schedule });
  const copy = () => structuredClone(full);
  const first = { memberId: "one", instrument: "Flauta", vocal: "Melodia" };
  let next = copy();
  next.occupations["2026-12-06"].evening = [first];
  const saved = save(next);
  assert.deepEqual(saved.occupations["2026-12-06"], { morning: [first], evening: [first] });
  full.version = saved.version;
  for (const bad of [
    { ...first, instrument: ["Flauta", "Baixo"] },
    { ...first, vocal: ["Melodia", "Tenor"] },
    { ...first, instrument: "Desconhecido" },
    { ...first, vocal: "Desconhecido" },
    { ...first, instrument: "", vocal: "" }
  ]) {
    next = copy(); next.occupations["2026-12-06"].morning = [bad];
    assert.match(save(next).error, /Ocupação/);
  }
  next = copy(); next.occupations["2026-12-06"].morning = [first, first];
  assert.match(save(next).error, /duplicada/);
  for (const bad of ["http://example.com", "https://", "https://example..com", "https://example.com/" + "a".repeat(2000), 42]) {
    next = copy(); next.songLinks.both.youtube = bad;
    assert.match(save(next).error, /Link/);
  }
  next = copy(); delete next.songLinks.unused;
  next.sharedSongs["2026-12-06"].morning = ["both"];
  const retained = save(next);
  assert.equal(retained.songLinks.unused, undefined);
  assert.deepEqual(retained.songLinks.both, full.songLinks.both);
  assert.deepEqual(retained.sharedSongs["2027-01-03"].morning, ["published", "both"]);
});

test("repertório legado publicado revela seu link e desativação limpa votos e ocupações", () => {
  const fixture = planningFixture();
  fixture.repertoires = { "2027-01-03": { morning: [{ id: "unused", transpose: 0, capo: 0 }], evening: [] } };
  const { api, manager } = planningService(fixture);
  assert.ok(api.get().songLinks.unused);
  const user = { id: "two", name: "Pessoa.Dois", role: "member", instruments: ["Baixo"], vocals: [] };
  const created = api.post({ action: "personalProfile", name: user.name, profile: user, createOnly: true });
  assert.equal(created.version, 1);
  assert.equal(api.post({ action: "adminSetUserActive", ...manager, name: user.name, expectedVersion: 1, active: false }).user.active, false);
  const full = api.post({ action: "adminGetPlanning", ...manager });
  assert.equal(full.availability.two, undefined);
  assert.equal(full.availabilityBySession.two, undefined);
  assert.deepEqual(full.occupations["2027-01-03"].morning, []);
  assert.deepEqual(full.assignments["2027-01-03"], []);
});

test("repertório compartilhado só é público e importável após publicação, sem apagar cópias pessoais", () => {
  const fixture = planningFixture();
  const privateEntry = { id: "privada", transpose: 2, capo: 1 };
  const publicEntry = { id: "publicada", transpose: 1, capo: 0 };
  const noPeriodEntry = { id: "sem-periodo", transpose: 0, capo: 2 };
  fixture.repertoires = {
    "2026-12-06": { morning: [privateEntry], evening: [] },
    "2027-01-03": { morning: [publicEntry], evening: [] },
    "2027-02-07": { morning: [noPeriodEntry], evening: [] }
  };
  const { api, manager } = planningService(fixture, true);
  const oldCopy = { ...privateEntry, capo: 4 };
  const local = { id: "local", transpose: 0, capo: 3 };
  api.post({ action: "personalSet", name: "Pessoa", date: "2026-12-06", session: "morning", entry: oldCopy });

  const publicView = api.get("one");
  assert.deepEqual(Object.keys(publicView.repertoires), ["2027-01-03"]);
  assert.deepEqual(publicView.repertoires["2027-01-03"].morning, [publicEntry]);
  assert.equal(api.post({ action: "adminGetPlanning", ...manager }).repertoires["2026-12-06"].morning[0].id, "privada");
  assert.match(api.post({ action: "personalImportShared", name: "Outra", date: "2026-12-06", session: "morning" }).error, /Não há/);
  assert.match(api.post({ action: "personalImportShared", name: "Outra", date: "2027-02-07", session: "morning" }).error, /Não há/);
  const localImport = api.post({ action: "personalImportShared", name: "Pessoa", date: "2026-12-06", session: "morning", entries: [local] });
  assert.deepEqual(localImport.repertoires["2026-12-06"].morning, [oldCopy, local]);
  assert.deepEqual(api.post({ action: "personalImportShared", name: "Outra", date: "2027-01-03", session: "morning" })
    .repertoires["2027-01-03"].morning, [publicEntry]);

  let full = api.post({ action: "adminGetPlanning", ...manager });
  full.periods["2026-12"].votingClosed = true;
  full.periods["2026-12"].locked = true;
  full = api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: full });
  assert.deepEqual(api.get().repertoires["2026-12-06"].morning, [privateEntry]);
  assert.deepEqual(api.post({ action: "personalImportShared", name: "Outra", date: "2026-12-06", session: "morning" })
    .repertoires["2026-12-06"].morning, [privateEntry]);
  full.periods["2026-12"].locked = false;
  full = api.post({ action: "save", ...manager, expectedVersion: full.version, schedule: full });
  assert.equal(api.get().repertoires["2026-12-06"], undefined);
  assert.deepEqual(api.getPersonal("Outra").repertoires["2026-12-06"].morning, [privateEntry]);
  assert.deepEqual(api.getPersonal("Pessoa").repertoires["2026-12-06"].morning, [oldCopy, local]);
  assert.deepEqual(full.repertoires["2026-12-06"].morning, [privateEntry]);
});

test("salvamento de cliente antigo a partir de visão pública preserva repertório oculto", () => {
  const fixture = planningFixture();
  const privateEntry = { id: "privada", transpose: 2, capo: 1 };
  fixture.repertoires = { "2026-12-06": { morning: [privateEntry], evening: [] } };
  const { api, manager } = planningService(fixture);
  const old = api.get("one");
  assert.deepEqual(old.repertoires, {});
  for (const field of ["availabilityBySession", "occupations", "sharedSongs", "songLinks"]) delete old[field];
  const saved = api.post({ action: "save", ...manager, expectedVersion: old.version, schedule: old });
  assert.deepEqual(saved.repertoires["2026-12-06"].morning, [privateEntry]);
  assert.deepEqual(api.post({ action: "adminGetPlanning", ...manager }).repertoires["2026-12-06"].morning, [privateEntry]);
});

test("datas especiais exigem horário, preservam turnos antigos e rejeitam voto no turno desativado", () => {
  const { api, manager } = planningService(planningFixture());
  let full = api.post({ action: "adminGetPlanning", ...manager });
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule });
  full.dates.push("2026-12-04");
  assert.match(save(full).error, /horário/i);
  full.rehearsalTimes["2026-12-04"] = { morning: "25:00", evening: "" };
  assert.match(save(full).error, /inválido/i);
  full.rehearsalTimes["2026-12-04"] = { morning: "09:15", evening: "" };
  full = save(full);
  assert.deepEqual(full.rehearsalTimes["2026-12-04"], { morning: "09:15", evening: "" });
  assert.match(api.post({ action: "availabilitySession", memberId: "one", date: "2026-12-04",
    session: "evening", available: true }).error, /não está ativo/);
  delete full.rehearsalTimes;
  full = save(full);
  assert.deepEqual(full.rehearsalTimes["2026-12-04"], { morning: "09:15", evening: "" });
});

test("quinto domingo comum não aceita votos, mas data especial permite turno programado", () => {
  const fixture = planningFixture();
  fixture.periods["2026-11"] = { start: "2026-12-01", end: "2026-12-05", locked: false, votingClosed: false };
  fixture.occupations["2026-11-29"] = {
    morning: [{ memberId: "one", instrument: "Flauta", vocal: "Melodia" }],
    evening: [{ memberId: "two", instrument: "Baixo", vocal: "" }]
  };
  const { api, manager } = planningService(fixture, true);
  const vote = session => api.post({ action: "availabilitySession", memberId: "one", date: "2026-11-29", session, available: true });
  assert.match(vote("evening").error, /não está ativo/);
  assert.match(vote("morning").error, /não está ativo/);
  let full = api.post({ action: "adminGetPlanning", ...manager });
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule });
  full.periods["2026-11"].votingClosed = true;
  full.periods["2026-11"].locked = true;
  full = save(full);
  assert.equal(full.periods["2026-11"].locked, true);
  full.periods["2026-11"].locked = false;
  full.periods["2026-11"].votingClosed = false;
  full.dates.push("2026-11-29");
  full.rehearsalTimes["2026-11-29"] = { morning: "", evening: "18:00" };
  full = save(full);
  assert.ok(!vote("evening").error);
  assert.match(vote("morning").error, /não está ativo/);
});

test("datas especiais antigas sem horário permanecem, mas precisam ser revisadas antes de publicar", () => {
  const fixture = planningFixture();
  delete fixture.rehearsalTimes;
  const { api, manager } = planningService(fixture, true);
  let full = api.post({ action: "adminGetPlanning", ...manager });
  const save = schedule => api.post({ action: "save", ...manager, expectedVersion: schedule.version, schedule });
  full.periods["2026-12"].votingClosed = true;
  full = save(full);
  full.periods["2026-12"].locked = true;
  assert.match(save(full).error, /horários de todas as datas especiais/);
  full.rehearsalTimes["2026-12-03"] = { morning: "08:30", evening: "" };
  full = save(full);
  assert.equal(full.periods["2026-12"].locked, true);
});
