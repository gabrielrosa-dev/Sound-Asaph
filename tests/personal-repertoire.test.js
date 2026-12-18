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
  vm.runInContext(["validProfile", "validDate", "isSunday", "personalName", "personalKey", "validPersonal"].map(extract).join("\n"), context);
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

test("trocar de conta exige cadastro existente e conserva seu papel", async () => {
  const listener = source.match(/\$\("#switch-account-form"\)\.addEventListener\("submit", async event => \{[\s\S]*?\n\}\);/);
  assert.ok(listener);
  const nodes = {
    "#switch-account-form": { addEventListener: (type, handler) => { nodes.submit = handler; } },
    "#switch-account-name": { value: "Inexistente.Teste" },
    "#switch-account-error": { textContent: "" },
    "#switch-account-dialog": { close() { this.closed = true; } }
  };
  let account = { profile: null };
  let activated = null;
  let leaderVerified = false;
  const context = {
    $: selector => nodes[selector],
    personalBusy: false, personalReadId: 0,
    fetchPersonalAccount: async () => account,
    activatePersonalAccount: async value => { activated = value; return true; },
    leaderCredentials: async () => { leaderVerified = true; },
    withButtonBusy: async (button, text, action) => action(),
    notify() {}, console: { error() {} }
  };
  vm.createContext(context);
  vm.runInContext(listener[0], context);
  const submit = () => nodes.submit({ preventDefault() {}, submitter: {} });
  await submit();
  assert.match(nodes["#switch-account-error"].textContent, /não encontrado/i);
  assert.equal(activated, null);
  account = { profile: { id: "sub", name: "Sub.Teste", role: "subleader" } };
  nodes["#switch-account-name"].value = "Sub.Teste";
  await submit();
  assert.equal(activated.profile.role, "subleader");
  assert.equal(leaderVerified, true);
  account = { profile: { id: "leader", name: "Lider.Teste", role: "admin" } };
  context.leaderCredentials = async () => { throw new Error("Senha incorreta."); };
  activated = null;
  await submit();
  assert.equal(activated, null);
  assert.match(nodes["#switch-account-error"].textContent, /Senha incorreta/);
  context.leaderCredentials = async () => { leaderVerified = true; };
  await submit();
  assert.equal(leaderVerified, true);
  assert.equal(activated.profile.role, "admin");
});

test("seleção de cargo no perfil exige senha e mantém o cadastro após erro", async () => {
  const listener = source.match(/\$\("#profile-form"\)\.addEventListener\("submit", async event => \{[\s\S]*?\n\}\);/);
  assert.ok(listener);
  const member = { id: "m", name: "Pessoa.Teste", role: "member", instruments: ["Teclado"], vocals: [] };
  let account = { profile: member, version: 1, repertoires: {} };
  let password = "errada";
  const nodes = {
    "#profile-form": { addEventListener: (type, handler) => { nodes.submit = handler; } },
    "#profile-name": { value: member.name },
    "#profile-role": { value: "subleader", dataset: { changed: "true" } },
    "#profile-create-new": { checked: false },
    "#profile-error": { textContent: "" },
    "#schedule-view": { hidden: true },
    "#profile-dialog": { close() { this.closed = true; } }
  };
  const context = {
    $: selector => nodes[selector], profile: member, apiUrl: "https://example.test/exec",
    personalBusy: false, personalReadId: 0, instrumentPriority: ["Teclado"], vocalPriority: [],
    validProfile: value => !!value, validRegistrationName: () => true,
    personalName: value => value.toLowerCase(), fetchPersonalAccount: async () => account,
    ensureLeadershipConfigured: async () => {}, prompt: () => password,
    savePersonalProfile: async (name, next, create, version, existing, suppliedPassword) => {
      if (suppliedPassword !== "correta") throw new Error("Senha incorreta.");
      account = { ...account, profile: next, version: version + 1 };
      return account;
    },
    leaderCredentials: async () => ({}), activatePersonalAccount: async value => { context.profile = value.profile; return true; },
    withButtonBusy: async (button, text, action) => action(), notify() {}, console: { error() {} }
  };
  vm.createContext(context);
  vm.runInContext(listener[0], context);
  const submit = () => nodes.submit({ preventDefault() {}, submitter: {} });
  await submit();
  assert.equal(account.profile.role, "member");
  assert.match(nodes["#profile-error"].textContent, /Senha incorreta/);
  password = "correta";
  await submit();
  assert.equal(account.profile.id, member.id);
  assert.equal(context.profile.role, "subleader");
  assert.equal(nodes["#profile-dialog"].closed, true);
  assert.equal(nodes["#profile-error"].textContent, "");
});

test("trocar de perfil invalida o planejamento anterior e atualiza a escala", async () => {
  const fn = source.match(/async function activatePersonalAccount\(account\) \{[\s\S]*?\n\}/);
  assert.ok(fn);
  const manager = { id: "leader", name: "Lider.Teste", role: "admin" };
  const member = { id: "member", name: "Pessoa.Teste", role: "member" };
  const saved = [];
  const calls = [];
  const context = {
    profile: manager, personal: null, personalAvailable: false,
    scheduleReadId: 0, schedulePlanningActor: "leader",
    adminUsers: [manager], adminUsersLoaded: true, adminUsersMessage: "",
    expandedScheduleDates: new Set(["2026-12-20"]), openScheduleEditors: new Set(["2026-12-20:morning"]),
    KEYS: { profile: "profile" }, apiUrl: "https://example.test/exec",
    validProfile: value => !!value,
    personalName: value => value.toLowerCase(), personalKey: value => value.toLowerCase(),
    persist: (key, value) => saved.push({ key, value }),
    $: () => ({ hidden: false }),
    applyProfile: () => calls.push("profile"),
    personalStatus: () => calls.push("status"),
    renderSetlist: () => calls.push("repertoire"),
    renderSchedule: () => calls.push("render"),
    loadSchedule: async () => calls.push("reload"),
    registerMember: async () => { calls.push("register"); return true; },
    isManager: () => context.profile.role === "admin",
    loadAdminUsers: async () => calls.push("users"),
    readStored: () => "token", leaderTokenKey: id => id
  };
  vm.createContext(context);
  vm.runInContext(fn[0], context);
  const account = { profile: member, version: 1, repertoires: {} };
  await context.activatePersonalAccount(account);
  assert.equal(context.profile, member);
  assert.equal(context.scheduleReadId, 1);
  assert.equal(context.schedulePlanningActor, "");
  assert.equal(context.adminUsersLoaded, false);
  assert.equal(context.expandedScheduleDates.size, 0);
  assert.ok(saved.some(item => item.key === "profile" && item.value === member));
  assert.deepEqual(calls, ["profile", "status", "repertoire", "render", "reload", "register"]);
  calls.length = 0;
  await context.activatePersonalAccount({ profile: manager, version: 1, repertoires: {} });
  assert.deepEqual(calls, ["profile", "status", "repertoire", "render", "reload", "register", "users"]);
  calls.length = 0;
  await context.activatePersonalAccount({ profile: { ...manager, instruments: ["Violão"] }, version: 2, repertoires: {} });
  assert.deepEqual(calls, ["profile", "status", "repertoire", "register", "users"]);
});
