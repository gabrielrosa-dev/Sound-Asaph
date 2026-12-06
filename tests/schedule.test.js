"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function service() {
  let contents = null;
  const file = {
    getBlob: () => ({ getDataAsString: () => contents }),
    setContent: value => { contents = value; }
  };
  const folder = {
    getFilesByName: () => ({ hasNext: () => contents !== null, next: () => file }),
    createFile: (name, value) => { contents = value; }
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
  return { post, get: () => JSON.parse(context.doGet()) };
}

test("vocal único é validado no serviço, inclusive em dados adulterados", () => {
  const api = service();
  const invalid = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: [], vocal: ["Melodia", "Tenor"] } });
  assert.match(invalid.error, /apenas um vocal/);
  const valid = api.post({ action: "register", member: { id: "one", name: "Pessoa", instruments: ["Teclado"], vocal: "Melodia" } });
  assert.equal(valid.members[0].vocal, "Melodia");
  assert.deepEqual(valid.members[0].instruments, ["Teclado"]);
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
