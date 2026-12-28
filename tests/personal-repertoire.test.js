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

test("janela da conta fecha ao clicar fora, sem fechar por cliques internos", () => {
  const listener = source.match(/\$\("#account-dialog"\)\.addEventListener\("click", event => \{[\s\S]*?\n\}\);/);
  assert.ok(listener);
  let handler;
  let closed = 0;
  const dialog = {
    addEventListener: (type, callback) => { handler = callback; },
    getBoundingClientRect: () => ({ left: 100, right: 400, top: 100, bottom: 300 }),
    close: () => { closed++; }
  };
  vm.runInNewContext(listener[0], { $: () => dialog });
  handler({ target: {}, clientX: 50, clientY: 50 });
  handler({ target: dialog, clientX: 200, clientY: 200 });
  assert.equal(closed, 0);
  handler({ target: dialog, clientX: 50, clientY: 200 });
  handler({ target: dialog, clientX: 200, clientY: 350 });
  assert.equal(closed, 2);
  const keyboard = source.match(/\$\("#account-dialog"\)\.addEventListener\("keydown", event => \{[\s\S]*?\n\}\);/);
  assert.ok(keyboard);
  vm.runInNewContext(keyboard[0], { $: () => dialog });
  let prevented = false;
  handler({ key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(closed, 2);
  handler({ key: "Escape", preventDefault() { prevented = true; } });
  assert.equal(closed, 3);
  assert.equal(prevented, true);
});

test("perfil membro criado pelo Google pode acessar sem instrumentos ou vocais", () => {
  const context = { INSTRUMENTS: ["Violão"], VOCALS: ["Melodia"] };
  vm.createContext(context);
  vm.runInContext(extract("validProfile"), context);
  assert.equal(context.validProfile({
    id: "google-member", name: "Novo.Usuario", role: "member", instruments: [], vocals: [],
    email: "novo.usuario@gmail.com"
  }), true);
  assert.equal(context.validProfile({
    id: "member", name: "Novo.Usuario", role: "member", instruments: [], vocals: [], email: ""
  }), true);
});

test("login Google abre cadastro novo e exige senha apenas para liderança", async () => {
  const nodes = {};
  const node = selector => nodes[selector] ||= {
    value: "", checked: false, hidden: false, open: false, textContent: "",
    replaceChildren() {}, showModal() { this.open = true; }, close() { this.open = false; }
  };
  node("#keep-google-login").checked = true;
  node("#google-login-dialog").open = true;
  let callback;
  let account = null;
  let passwordCalls = 0;
  let activated = null;
  let failPassword = false;
  let photoImportSupported = false;
  let selectedPhotoImports = 0;
  const context = {
    $: node, $$: () => [], URL, googleClientId: "client", apiUrl: "https://example.test/exec",
    googleCredential: "", googleLoginBusy: false, pendingGoogleRegistration: false, pendingProfilePhoto: null, profile: null,
    profilePhotoReadId: 0, profilePhotoLoading: false,
    instrumentPriority: [], vocalPriority: [], KEYS: { keepGoogleSession: "keep" },
    google: { accounts: { id: { initialize: options => { callback = options.callback; }, renderButton() {} } } },
    fetchPersonal: async (url, options) => ({
      ok: true, json: async () => options?.method === "POST" ? { email: "novo@example.com", name: "Novo Usuario", account } :
        { googleRegistration: true, googlePhotoImport: photoImportSupported }
    }),
    persist() {}, persistGoogleSession() {}, rememberGoogleCredential() {}, renderPriorities() {}, resetProfilePhotoEditor() {},
    renderProfileAvatar() {}, applyProfile() {}, notify() {},
    importLeadershipGooglePhoto: async value => value,
    importSelectedGooglePhoto: async value => { selectedPhotoImports++; return value; },
    sessionStorage: { removeItem() {} }, googleCredentialExpiresAt: 0,
    validProfile: value => !!value, validPersonal: () => true,
    leaderCredentials: async () => { passwordCalls++; if (failPassword) throw new Error("Senha incorreta."); },
    activatePersonalAccount: async value => { activated = value; }
  };
  vm.createContext(context);
  vm.runInContext(extract("initGoogleSignIn"), context);
  context.initGoogleSignIn();
  await callback({ credential: "token" });
  assert.equal(node("#profile-dialog").open, true);
  assert.equal(node("#profile-email").value, "novo@example.com");
  assert.equal(activated, null);
  assert.equal(passwordCalls, 0);

  account = { profile: { id: "m", name: "Novo.Usuario", email: "novo@example.com", role: "member", instruments: [], vocals: [] } };
  await callback({ credential: "token" });
  assert.equal(activated, account);
  assert.equal(passwordCalls, 0);

  for (const role of ["admin", "subleader"]) {
    account = { profile: { id: role, name: "Novo.Usuario", email: "novo@example.com", role } };
    activated = null;
    failPassword = true;
    await callback({ credential: "token" });
    assert.equal(activated, null);
    assert.match(node("#google-login-error").textContent, /senha incorreta/i);
    failPassword = false;
    await callback({ credential: "token" });
    assert.equal(activated, account);
  }
  assert.equal(passwordCalls, 4);
  context.profile = account.profile;
  node("#profile-dialog").open = true;
  activated = null;
  await callback({ credential: "new-token" });
  assert.equal(activated, null);
  assert.equal(node("#profile-dialog").open, true);
  assert.equal(node("#profile-email").value, "novo@example.com");
  account = { profile: { id: "outra", name: "Outra.Pessoa", email: "novo@example.com", role: "member" } };
  await callback({ credential: "different-token" });
  assert.match(node("#profile-error").textContent, /não corresponde/i);
  assert.equal(activated, null);
  account = { profile: { ...context.profile, photo: "data:image/jpeg;base64,QUJD" } };
  node("#profile-google-photo").checked = true;
  await callback({ credential: "token" });
  assert.match(node("#profile-error").textContent, /reimplante/i);
  assert.equal(selectedPhotoImports, 0);
  photoImportSupported = true;
  context.pendingProfilePhoto = "data:image/jpeg;base64,Rk9P";
  await callback({ credential: "token" });
  assert.equal(selectedPhotoImports, 1);
  assert.equal(context.pendingProfilePhoto, null);
  assert.equal(context.profile.photo, account.profile.photo);
  assert.equal(node("#profile-google-photo").checked, false);
});

test("importação escolhida confirma perfil e envia autorização de liderança", async () => {
  let sent;
  const account = { profile: { id: "lider", name: "Lider.Teste", role: "admin", photo: "data:image/jpeg;base64,QUJD" } };
  const context = {
    apiUrl: "https://example.test/exec", googleCredential: "google-token",
    leaderCredentials: async () => ({ leaderToken: "leader-token" }),
    validProfile: value => !!value, validPersonal: () => true,
    fetchPersonal: async (url, options) => {
      sent = JSON.parse(options.body);
      return { ok: true, json: async () => ({ email: "lider@example.com", account }) };
    }
  };
  vm.createContext(context);
  vm.runInContext(`async ${extract("importSelectedGooglePhoto")}`, context);
  await context.importSelectedGooglePhoto({ email: "lider@example.com", account });
  assert.equal(sent.action, "googlePhotoImport");
  assert.equal(sent.profileId, "lider");
  assert.equal(sent.leaderToken, "leader-token");
  await assert.rejects(context.importSelectedGooglePhoto({ email: "outro@example.com", account }), /confirmar a foto/i);
});

test("acesso não mantido usa armazenamento de sessão para perfil e liderança", () => {
  const store = () => {
    const data = new Map();
    return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  };
  const context = {
    localStorage: store(), sessionStorage: store(), console,
    KEYS: { profile: "profile", keepGoogleSession: "keep" }
  };
  vm.createContext(context);
  vm.runInContext([extract("readStored"), extract("persist")].join("\n"), context);
  context.persist("keep", false);
  context.persist("profile", { id: "member" });
  context.persist("sound-asaph-leader-session:leader", "token");
  assert.equal(context.localStorage.getItem("profile"), null);
  assert.equal(context.readStored("profile", null).id, "member");
  assert.equal(context.readStored("sound-asaph-leader-session:leader", ""), "token");
  context.sessionStorage = store();
  assert.equal(context.readStored("profile", null), null);
  assert.equal(context.readStored("sound-asaph-leader-session:leader", ""), "");
});

test("confirmação Google é restaurada apenas para o mesmo perfil e enquanto válida", () => {
  const data = new Map();
  const sessionStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const context = { sessionStorage, console, KEYS: { googleCredential: "credential" }, apiUrl: "https://example.test/exec",
    googleCredential: "token-de-teste", googleCredentialExpiresAt: 0, notify() {} };
  vm.createContext(context);
  vm.runInContext([extract("restoreGoogleCredential"), extract("rememberGoogleCredential")].join("\n"), context);
  const account = { profile: { id: "p1", email: "nome@example.com" } };
  context.rememberGoogleCredential(account, "nome@example.com", Math.floor(Date.now() / 1000) + 3600);
  assert.equal(context.restoreGoogleCredential(account.profile), "token-de-teste");
  assert.equal(context.restoreGoogleCredential({ id: "p2", email: "nome@example.com" }), "");
  context.rememberGoogleCredential(account, "nome@example.com", Math.floor(Date.now() / 1000) - 1);
  assert.equal(context.restoreGoogleCredential(account.profile), "");
});

test("importação da foto da liderança envia a autorização administrativa", async () => {
  const found = source.match(/async function importLeadershipGooglePhoto\(verified\) \{[\s\S]*?\n\}/);
  assert.ok(found);
  const account = { profile: { id: "lider", name: "Lider.Teste", role: "admin" } };
  let sent;
  const context = {
    apiUrl: "https://example.test/exec", googleCredential: "google-token",
    leaderCredentials: async () => ({ leaderToken: "leader-token" }),
    validProfile: () => true, validPersonal: () => true,
    fetchPersonal: async (url, options) => {
      sent = JSON.parse(options.body);
      return { ok: true, json: async () => ({ email: "lider@example.com", account, needsPhotoImport: false }) };
    }
  };
  vm.createContext(context);
  vm.runInContext(found[0], context);
  await context.importLeadershipGooglePhoto({ email: "lider@example.com", account, needsPhotoImport: true });
  assert.equal(sent.leaderToken, "leader-token");
  assert.equal(sent.idToken, "google-token");
});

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

test("perfil fixo mantém membro e não permite alteração de cargo no cadastro pessoal", async () => {
  const listener = source.match(/\$\("#profile-form"\)\.addEventListener\("submit", async event => \{[\s\S]*?\n\}\);/);
  assert.ok(listener);
  const member = { id: "m", name: "Pessoa.Teste", role: "member", instruments: ["Teclado"], vocals: [] };
  let account = { profile: member, version: 1, repertoires: {} };
  const nodes = {
    "#profile-form": { addEventListener: (type, handler) => { nodes.submit = handler; } },
    "#profile-name": { value: member.name },
    "#profile-email": { value: "" },
    "#profile-role": { value: "subleader", dataset: { changed: "true" } },
    "#profile-create-new": { checked: false },
    "#profile-error": { textContent: "" },
    "#schedule-view": { hidden: true },
    "#profile-dialog": { close() { this.closed = true; } }
  };
  const context = {
    $: selector => nodes[selector], profile: member, apiUrl: "https://example.test/exec",
    adminUserBeingEdited: null,
    personalBusy: false, personalReadId: 0, pendingGoogleRegistration: false, profilePhotoLoading: false, pendingProfilePhoto: null,
    googleCredentialExpiresAt: 0,
    instrumentPriority: ["Teclado"], vocalPriority: [],
    validProfile: value => !!value, validRegistrationName: () => true,
    personalName: value => value.toLowerCase(), fetchPersonalAccount: async () => account,
    ensureLeadershipConfigured: async () => {}, prompt: () => "",
    savePersonalProfile: async (name, next, create, version, existing, suppliedPassword) => {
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
  assert.equal(account.profile.id, member.id);
  assert.equal(context.profile.role, "member");
  assert.equal(nodes["#profile-dialog"].closed, true);
  assert.equal(nodes["#profile-error"].textContent, "");
  const leader = { ...member, id: "leader", role: "admin" };
  account = { profile: leader, version: 1, repertoires: {} };
  context.profile = leader;
  await submit();
  assert.equal(account.profile.role, "admin");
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

test("aviso aparece somente para votação aberta e não respondida pela conta atual", () => {
  const nodes = {
    "#voting-prompt-message": {}, "#voting-prompt-error": {}, "#voting-prompt-later": {},
    "#voting-prompt-dialog": { showModal() { this.opened = true; } }
  };
  const context = {
    profile: { id: "ana" }, personalAvailable: true, votingScheduleActor: "ana",
    personal: { votingPromptMonths: ["2026-12"] }, apiUrl: "https://example.test/exec",
    schedule: { periods: { "2026-12": {}, "2027-01": {}, "2027-02": {} } },
    deferredVotingPrompts: new Set(), activeVotingPrompt: null, votingPromptUpgradeNotified: false,
    document: { querySelector: () => null }, validProfile: value => !!value,
    periodOpen: month => month !== "2027-02", $: selector => nodes[selector],
    notify(message) { context.message = message; }
  };
  vm.createContext(context);
  vm.runInContext(extract("maybeShowVotingPrompt"), context);
  context.maybeShowVotingPrompt();
  assert.equal(context.activeVotingPrompt.month, "2027-01");
  assert.equal(context.activeVotingPrompt.memberId, "ana");
  assert.equal(nodes["#voting-prompt-dialog"].opened, true);
  assert.match(nodes["#voting-prompt-message"].textContent, /janeiro de 2027/);
  nodes["#voting-prompt-dialog"].opened = false;
  context.personal.votingPromptMonths.push("2027-01");
  context.maybeShowVotingPrompt();
  assert.equal(nodes["#voting-prompt-dialog"].opened, false);
  context.personal.votingPromptMonths = undefined;
  context.maybeShowVotingPrompt();
  assert.match(context.message, /reimplante o Apps Script/);
  assert.equal(nodes["#voting-prompt-dialog"].opened, false);
  context.votingScheduleActor = "outra";
  context.message = "";
  context.maybeShowVotingPrompt();
  assert.equal(context.message, "");
});

test("respostas do aviso abrem a escala somente após confirmação e preservam erro", async () => {
  const nodes = {
    "#voting-prompt-yes": {}, "#voting-prompt-no": {}, "#voting-prompt-later": {},
    "#voting-prompt-error": {}, "#schedule-month": {},
    "#voting-prompt-dialog": { close() { this.closed = true; } }
  };
  const calls = [];
  let success = true;
  const context = {
    activeVotingPrompt: { month: "2027-01", memberId: "ana" }, personalBusy: false, profile: { id: "ana" },
    $: selector => nodes[selector],
    updatePersonal: async (action, data) => { calls.push([action, data.month]); return success; },
    setScheduleTab: tab => calls.push(["tab", tab]), showPage: page => calls.push(["page", page]),
    renderSchedule: () => calls.push(["render"]), registerMember: async () => calls.push(["register"]),
    notify: message => calls.push(["notify", message])
  };
  vm.createContext(context);
  vm.runInContext(`async ${extract("answerVotingPrompt")}`, context);
  await context.answerVotingPrompt(true);
  assert.equal(nodes["#schedule-month"].value, "2027-01");
  assert.deepEqual(calls.map(call => call[0]), ["personalVotingPrompt", "tab", "page", "render", "register"]);
  assert.equal(nodes["#voting-prompt-dialog"].closed, true);
  context.activeVotingPrompt = { month: "2027-02", memberId: "ana" };
  nodes["#voting-prompt-dialog"].closed = false;
  calls.length = 0;
  success = false;
  await context.answerVotingPrompt(false);
  assert.equal(nodes["#voting-prompt-dialog"].closed, false);
  assert.equal(nodes["#voting-prompt-later"].hidden, false);
  assert.match(nodes["#voting-prompt-error"].textContent, /não foi possível/i);
  assert.deepEqual(calls.map(call => call[0]), ["personalVotingPrompt"]);
  success = true;
  await context.answerVotingPrompt(false);
  assert.equal(nodes["#voting-prompt-dialog"].closed, true);
  assert.deepEqual(calls.map(call => call[0]), ["personalVotingPrompt", "personalVotingPrompt"]);
});
