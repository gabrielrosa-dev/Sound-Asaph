"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
function extract(name) {
  const found = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
  assert.ok(found, `${name} não encontrada`);
  return found[0];
}

test("cópias pessoais usam o nome e a origem, validando data, perfil e ajustes", () => {
  const context = {
    KEYS: { personal: "personal:" }, apiUrl: "https://example.test/exec",
    INSTRUMENTS: ["Teclado"], VOCALS: ["Tenor"]
  };
  vm.createContext(context);
  vm.runInContext(["validProfile", "isSunday", "personalName", "personalKey", "validPersonal"].map(extract).join("\n"), context);
  assert.equal(context.personalKey("  PESSOA   UM "), context.personalKey("pessoa um"));
  assert.notEqual(context.personalKey("pessoa um"), context.personalKey("pessoa um", "local"));
  assert.notEqual(context.personalKey("pessoa um"), context.personalKey("outra pessoa"));
  const value = {
    name: "pessoa um", version: 1,
    profile: { id: "um", name: "Pessoa Um", role: "member", instruments: ["Teclado"], vocals: [] },
    repertoires: { "2026-12-13": { morning: [{ id: "s", transpose: 2, capo: 3 }], evening: [] } }
  };
  assert.equal(context.validPersonal(value, "Pessoa Um"), true);
  assert.equal(context.validPersonal(value, "Outra pessoa"), false);
  assert.equal(context.isSunday("2026-02-29"), false);
  value.repertoires["2026-12-13"].morning[0].capo = 13;
  assert.equal(context.validPersonal(value, "Pessoa Um"), false);
});
