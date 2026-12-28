"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
function functionSource(name) {
  const match = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
  assert.ok(match, `${name} não encontrada`);
  return match[0];
}

function node(tag, className = "", textContent = "") {
  return {
    tag, className, textContent, children: [], dataset: {}, attributes: {},
    classList: {
      values: new Set(),
      add(value) { this.values.add(value); },
      contains(value) { return this.values.has(value); }
    },
    get childElementCount() { return this.children.length; },
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
}

function fixture(availability = {}) {
  const nodes = {
    "#suggestion-title": node("h2"),
    "#suggestion-summary": node("p"),
    "#suggestion-guidance": node("p"),
    "#suggestion-preview-list": node("div"),
    "#suggestion-save-error": node("p"),
    "#apply-schedule-suggestion": node("button")
  };
  const context = {
    VOCALS: ["Melodia", "Contralto", "Tenor"],
    INSTRUMENTS: ["Teclado", "Violão", "Guitarra", "Baixo", "Bateria"],
    schedule: {
      members: [
        { id: "ana", name: "Ana.Silva", instruments: ["Violão"], vocals: ["Melodia"] },
        { id: "bia", name: "Bia.Souza", instruments: ["Teclado"], vocals: ["Tenor"] }
      ],
      dates: ["2026-12-24"],
      periods: { "2026-11": { followMorningSetting: false }, "2026-12": { followMorningSetting: false } },
      rehearsalTimes: {},
      availability,
      availabilityBySession: Object.fromEntries(Object.entries(availability).map(([id, dates]) =>
        [id, { morning: dates, evening: [] }])),
      assignments: { "2026-12-06": ["bia"] }
    },
    today: () => "2026-12-14",
    $: selector => nodes[selector],
    element: node,
    dateLabel: date => date,
    nodes
  };
  vm.createContext(context);
  vm.runInContext([
    functionSource("scheduleDates"),
    functionSource("validDate"),
    functionSource("isSunday"),
    functionSource("isFifthSunday"),
    functionSource("sessionEnabled"),
    functionSource("memberRoles"),
    functionSource("rolePriority"),
    functionSource("createScheduleSuggestion"),
    functionSource("renderScheduleSuggestion")
  ].join("\n"), context);
  return context;
}

test("imagem da escala inclui fotos e não corta as últimas datas", async () => {
  const found = source.match(/async function exportScheduleImage\(month\) \{[\s\S]*?\n\}/);
  assert.ok(found);
  const calls = [];
  const drawing = {
    measureText: text => ({ width: text.length * 12 }), fillText: text => calls.push(["text", text]),
    drawImage: () => calls.push(["photo"]), createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, save() {}, restore() {}, beginPath() {}, arc() {}, clip() {}
  };
  const canvas = { width: 0, height: 0, getContext: () => drawing, toBlob: callback => callback({}) };
  const dates = ["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"];
  const day = { morning: [], evening: Array.from({ length: 8 }, () => ({ memberId: "ana", instrument: "Violão", vocal: "" })) };
  const context = {
    schedule: { periods: { "2026-12": { locked: true } }, members: [{ id: "ana", name: "Ana.Silva" }],
      occupations: Object.fromEntries(dates.map(date => [date, day])), sharedSongs: {} },
    songs: [], scheduleDates: () => dates, sessionEnabled: (date, session) => session === "evening",
    loadSchedulePhotos: async () => new Map([["ana", {}]]), profileInitials: () => "AS",
    document: { createElement: tag => tag === "canvas" ? canvas : { click() {} } },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} }, setTimeout() {}, notify() {}
  };
  vm.createContext(context);
  vm.runInContext([functionSource("wrapCanvasText"), found[0]].join("\n"), context);
  await context.exportScheduleImage("2026-12");
  assert.ok(canvas.height > 1350);
  assert.equal(calls.filter(item => item[0] === "photo").length, 32);
  assert.ok(calls.some(item => item[0] === "text" && item[1].includes("27/12")));
});

test("prévia distribui só datas futuras e não escala a mesma pessoa duas vezes por data", () => {
  const context = fixture({
    ana: ["2026-12-20", "2026-12-24"],
    bia: ["2026-12-20", "2026-12-27"]
  });
  const suggestion = context.createScheduleSuggestion("2026-12");

  assert.equal(JSON.stringify(suggestion.dates), JSON.stringify(["2026-12-20", "2026-12-24", "2026-12-27"]));
  assert.equal(suggestion.assignedDateCount, 3);
  assert.equal(suggestion.assignmentCount, 4);
  assert.equal(suggestion.assignments["2026-12-20"].length, 2);
  assert.equal(new Set(suggestion.assignments["2026-12-20"]).size, 2);
  assert.equal(JSON.stringify(context.schedule.assignments["2026-12-06"]), JSON.stringify(["bia"]));
});

test("sugestão usa votos por turno e pode combinar um instrumento e um vocal", () => {
  const context = fixture();
  context.schedule.availabilityBySession = {
    ana: { morning: ["2026-12-20"], evening: [] },
    bia: { morning: [], evening: ["2026-12-20"] }
  };
  const result = context.createScheduleSuggestion("2026-12");
  assert.equal(JSON.stringify(result.occupations["2026-12-20"].morning),
    JSON.stringify([{ memberId: "ana", instrument: "Violão", vocal: "Melodia" }]));
  assert.equal(JSON.stringify(result.occupations["2026-12-20"].evening),
    JSON.stringify([{ memberId: "bia", instrument: "Teclado", vocal: "Tenor" }]));
});

test("turnos dos novos meses seguem configuração global sem alterar meses antigos ou datas especiais", () => {
  const context = fixture();
  context.schedule.periods["2027-01"] = { followMorningSetting: true };
  context.schedule.morningEnabled = false;
  assert.equal(context.sessionEnabled("2026-12-20", "morning"), true);
  assert.equal(context.sessionEnabled("2027-01-03", "morning"), false);
  assert.equal(context.sessionEnabled("2027-01-03", "evening"), true);
  assert.equal(context.sessionEnabled("2027-01-31", "evening"), false);
  context.schedule.dates.push("2027-01-31");
  context.schedule.rehearsalTimes["2027-01-31"] = { morning: "09:00", evening: "" };
  assert.equal(context.sessionEnabled("2027-01-31", "morning"), true);
  assert.equal(context.sessionEnabled("2027-01-31", "evening"), false);
  context.schedule.morningEnabled = true;
  assert.equal(context.sessionEnabled("2027-01-03", "morning"), true);
});

test("quinto domingo comum não gera escala, mas data especial continua disponível", () => {
  const context = fixture();
  context.schedule.dates = [];
  context.schedule.availabilityBySession = {
    ana: { morning: ["2026-11-29"], evening: [] },
    bia: { morning: [], evening: ["2026-11-29"] }
  };
  context.today = () => "2026-11-01";
  let result = context.createScheduleSuggestion("2026-11");
  assert.equal(result.occupations["2026-11-29"], undefined);
  context.schedule.dates = ["2026-11-29"];
  context.schedule.rehearsalTimes["2026-11-29"] = { morning: "", evening: "18:00" };
  result = context.createScheduleSuggestion("2026-11");
  assert.equal(result.occupations["2026-11-29"].morning.length, 0);
  assert.equal(result.occupations["2026-11-29"].evening[0].memberId, "bia");
});

test("horários por domingo e datas especiais alimentam mensagens separadas", () => {
  const context = fixture();
  context.schedule.dates = ["2026-11-26"];
  context.schedule.rehearsalTimes = { "2026-11-26": { morning: "", evening: "19:15" } };
  context.schedule.dateDescriptions = { "2026-11-26": "Especial" };
  context.schedule.occupations = {
    "2026-11-01": { morning: [{ memberId: "ana", instrument: "Violão", vocal: "" }], evening: [{ memberId: "bia", instrument: "Teclado", vocal: "" }] }
  };
  context.schedule.sharedSongs = {};
  context.schedule.songLinks = {};
  context.songs = [];
  vm.runInContext([functionSource("rehearsalTime"), functionSource("scheduleMessage")].join("\n"), context);
  assert.deepEqual(["01", "08", "15", "22", "29"].map(day => context.rehearsalTime(`2026-11-${day}`, "morning")),
    ["08:30", "08:30", "08:30", "08:30", undefined]);
  assert.deepEqual(["01", "08", "15", "22", "29"].map(day => context.rehearsalTime(`2026-11-${day}`, "evening")),
    ["11:20", "17:20", "11:20", "17:20", undefined]);
  const morning = context.scheduleMessage("2026-11", "morning");
  const evening = context.scheduleMessage("2026-11", "evening");
  assert.match(morning, /Ana\.Silva/);
  assert.doesNotMatch(morning, /Bia\.Souza|Especial/);
  assert.match(evening, /Bia\.Souza/);
  assert.doesNotMatch(evening, /Ana\.Silva/);
  assert.match(evening, /QUINTA-FEIRA \| 26\/11 — Especial\nEnsaio: 19h15/);
});

test("mensagem para WhatsApp segue o formato com músicas, links e espaços vazios", () => {
  const context = fixture();
  context.scheduleDates = () => ["2026-12-06", "2026-12-24"];
  context.schedule.dateDescriptions = {};
  context.schedule.rehearsalTimes = { "2026-12-24": { morning: "", evening: "18:20" } };
  context.schedule.occupations = {
    "2026-12-24": { morning: [], evening: [{ memberId: "ana", instrument: "Violão", vocal: "Melodia" }] }
  };
  context.schedule.sharedSongs = { "2026-12-24": { morning: [], evening: ["one"] } };
  context.schedule.songLinks = { one: { youtube: "https://example.com/video", slides: "" } };
  context.songs = [{ id: "one", title: "Canção" }];
  vm.runInContext([functionSource("rehearsalTime"), functionSource("scheduleMessage")].join("\n"), context);
  assert.equal(context.scheduleMessage("2026-12", "evening"), [
    "ESCALA DE LOUVOR — DEZEMBRO/2026", "Período: Noite", "", "━━━━━━━━━━━━━━",
    "", "1º DOMINGO | 06/12", "Ensaio: 11h20", "Integrantes: A definir", "Músicas: A definir",
    "", "━━━━━━━━━━━━━━", "", "QUINTA-FEIRA | 24/12", "Ensaio: 18h20", "",
    "Integrantes:", "* Ana.Silva - Violão, Melodia", "", "Música:", "", "1. Canção",
    "YouTube: https://example.com/video", "Slides: ______", "", "━━━━━━━━━━━━━━"
  ].join("\n"));
});

test("prévia sem disponibilidade explica por que não há escala e impede aplicar", () => {
  const context = fixture();
  const suggestion = context.createScheduleSuggestion("2026-12");
  context.renderScheduleSuggestion(suggestion);

  assert.equal(suggestion.assignmentCount, 0);
  assert.equal(context.nodes["#apply-schedule-suggestion"].disabled, true);
  assert.match(context.nodes["#suggestion-guidance"].textContent, /Ninguém marcou disponibilidade/);
  assert.equal(context.nodes["#suggestion-preview-list"].children.length, 3);
  assert.equal(context.nodes["#suggestion-save-error"].hidden, true);
});

test("prévia mostra apenas turnos previstos e separa pessoas e funções", () => {
  const context = fixture();
  context.schedule.rehearsalTimes["2026-12-24"] = { morning: "", evening: "19:00" };
  const suggestion = {
    month: "2026-12", dates: ["2026-12-24"], emptyDates: [], assignedDateCount: 1, assignmentCount: 1,
    occupations: { "2026-12-24": { morning: [], evening: [{ memberId: "ana", instrument: "Violão", vocal: "Melodia" }] } }
  };
  context.renderScheduleSuggestion(suggestion);
  const [header, turns] = context.nodes["#suggestion-preview-list"].children[0].children;
  assert.equal(header.children[1].textContent, "Data especial");
  assert.equal(turns.children.length, 1);
  const person = turns.children[0].children[1].children[0];
  assert.equal(person.children[0].textContent, "Ana.Silva - Violão, Melodia");
});

test("escala mostra apenas ocupações preenchidas e nomes de cada pessoa", () => {
  const context = fixture();
  context.schedule.members.push({ id: "cai", name: "Caio.Lima", instruments: [], vocals: ["Melodia"] });
  context.schedule.occupations = {
    "2026-12-20": {
      morning: [
        { memberId: "ana", instrument: "", vocal: "Melodia" },
        { memberId: "cai", instrument: "", vocal: "Melodia" }
      ],
      evening: [
        { memberId: "bia", instrument: "Teclado", vocal: "Tenor" },
        { memberId: "ana", instrument: "Violão", vocal: "Melodia" }
      ]
    },
    "2026-12-27": { morning: [], evening: [] }
  };
  context.rehearsalTime = () => "08:30";
  vm.runInContext([functionSource("roleIcon"), functionSource("renderTurnTeam")].join("\n"), context);
  const members = new Map(context.schedule.members.map(member => [member.id, member]));
  const lines = session => context.renderTurnTeam("2026-12-20", session, members, false).children[2].children;
  const morning = lines("morning");
  assert.deepEqual(morning.map(line => line.children[1].textContent), ["Melodia"]);
  assert.deepEqual(morning[0].children[2].children.map(person => person.textContent), ["Ana.Silva", "Caio.Lima"]);
  const evening = lines("evening");
  assert.deepEqual(evening.map(line => line.children[1].textContent), ["Teclado", "Violão", "Melodia", "Tenor"]);
  assert.equal(evening[0].children[2].children[0].textContent, "Bia.Souza");
  assert.equal(evening[1].children[2].children[0].textContent, "Ana.Silva");
  const empty = context.renderTurnTeam("2026-12-27", "morning", members, false);
  assert.match(empty.children[2].textContent, /Nenhuma ocupação/);
});

test("ajuste de ocupações lista apenas quem votou no turno sem apagar atribuições anteriores", () => {
  const context = fixture();
  context.schedule.availabilityBySession = {
    ana: { morning: ["2026-12-20"], evening: [] },
    bia: { morning: [], evening: ["2026-12-20"] }
  };
  context.schedule.occupations = {
    "2026-12-20": { morning: [{ memberId: "bia", instrument: "Teclado", vocal: "" }], evening: [] }
  };
  context.element = (...args) => Object.assign(node(...args), { addEventListener() {} });
  context.document = { createElement: context.element };
  context.Option = function (label, value) { this.label = label; this.value = value; };
  context.rehearsalTime = () => "08:30";
  context.openScheduleEditors = new Set();
  context.renderProgramEditor = () => node("div");
  vm.runInContext([functionSource("roleIcon"), functionSource("renderTurnTeam")].join("\n"), context);
  const members = new Map(context.schedule.members.map(member => [member.id, member]));
  const editor = (date, session) => context.renderTurnTeam(date, session, members, true)
    .children.find(child => child.className === "occupation-editor");
  const editorNames = value => value.children.filter(child => child.className === "occupation-editor-row")
    .map(child => child.children[0].textContent);

  const morning = editor("2026-12-20", "morning");
  assert.deepEqual(editorNames(morning), ["Ana.Silva"]);
  assert.ok(morning.children.some(child => /Ocupações já salvas/.test(child.textContent)));
  assert.equal(context.schedule.occupations["2026-12-20"].morning[0].memberId, "bia");
  assert.deepEqual(editorNames(editor("2026-12-20", "evening")), ["Bia.Souza"]);
  const empty = editor("2026-12-27", "morning");
  assert.deepEqual(editorNames(empty), []);
  assert.ok(empty.children.some(child => /Ninguém marcou disponibilidade/.test(child.textContent)));

  context.schedule.availabilityBySession = {
    ana: { morning: ["2026-11-29"], evening: [] },
    bia: { morning: [], evening: ["2026-11-29"] }
  };
  assert.deepEqual(editorNames(editor("2026-11-29", "evening")), ["Bia.Souza"]);
  context.schedule.dates.push("2026-11-29");
  assert.deepEqual(editorNames(editor("2026-11-29", "evening")), ["Bia.Souza"]);
});

test("gestão unificada diferencia membros da escala e cadastros fora dela", () => {
  const context = {
    adminUsersLoaded: true,
    adminUsersMessage: "3 cadastros carregados.",
    showInactiveUsers: false,
    adminUsers: [
      { name: "Ana.Silva", active: true, profile: { id: "ana", instruments: ["Violão"], vocals: [] } },
      { name: "Bia.Souza", active: false, profile: { id: "bia", instruments: ["Teclado"], vocals: [] } },
      { name: "Caio.Lima", active: true, profile: { id: "caio", instruments: ["Baixo"], vocals: [] } }
    ],
    schedule: { members: [
      { id: "ana", name: "Ana.Silva", instruments: ["Violão"], vocals: [] },
      { id: "bia", name: "Bia.Souza", instruments: ["Teclado"], vocals: [] }
    ] },
    profile: { role: "admin" },
    $: selector => ({ "#team-management-list": list, "#team-management-status": status,
      "#toggle-inactive-users": toggleInactive })[selector],
    element: node,
    button: (text, className) => node("button", className, text),
    memberRoles: member => member.instruments,
    openAdminUserEditor() {},
    setAdminUserActive() {}
  };
  const list = node("div");
  const status = node("p");
  const toggleInactive = node("button");
  toggleInactive.querySelector = () => null;
  vm.createContext(context);
  vm.runInContext(functionSource("renderTeamManagement"), context);
  context.renderTeamManagement();

  assert.equal(list.children.length, 2);
  assert.equal(list.children[0].children[0].children[0].textContent, "Ana.Silva");
  assert.equal(list.children[0].children[1].textContent, "Na escala");
  assert.equal(list.children[0].children[2].children[1].textContent, "⊘");
  assert.equal(list.children[1].children[1].textContent, "Cadastro ativo · fora da escala");
  assert.equal(toggleInactive.attributes["aria-label"], "Mostrar desativados (1)");
  assert.equal(toggleInactive.attributes["aria-pressed"], "false");
  context.showInactiveUsers = true;
  context.renderTeamManagement();
  assert.equal(list.children.length, 3);
  assert.equal(list.children[1].children[1].textContent, "Cadastro inativo");
  assert.equal(list.children[1].children[2].children[1].textContent, "✓");
  assert.equal(list.children[2].children[1].textContent, "Cadastro ativo · fora da escala");
  assert.equal(toggleInactive.attributes["aria-label"], "Ocultar desativados");
  assert.equal(status.textContent, "3 cadastros carregados.");
});

test("cartões ocultam participantes até o clique e preservam abertura ao atualizar a escala", () => {
  function element(tag, className = "", textContent = "") {
    return {
      tag, className, textContent, children: [], attributes: {}, listeners: {}, hidden: false,
      classList: {
        values: new Set(),
        add(value) { this.values.add(value); },
        contains(value) { return this.values.has(value); }
      },
      append(...children) { this.children.push(...children); },
      replaceChildren() { this.children = []; },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, callback) { this.listeners[name] = callback; },
      click() { this.listeners.click?.({ target: this, currentTarget: this }); },
      closest() { return ["button", "input", "select", "label", "a"].includes(this.tag) ? this : null; }
    };
  }
  const nodes = {
    "#schedule-month": { value: "2026-12" },
    "#period-start": {}, "#period-end": {}, "#lock-schedule": {}, "#close-voting": {}, "#reopen-expired-voting": {},
    "#schedule-dates": element("div"), "#morning-policy-controls": {}, "#toggle-morning-policy": {}, "#copy-schedule-morning": {}
  };
  const context = {
    profile: { id: "ana", role: "admin" },
    schedule: {
      periods: {}, dates: ["2026-12-24"], dateDescriptions: { "2026-12-24": "Culto especial" }, rehearsalTimes: {},
      members: [{ id: "ana", name: "Ana.Silva", instruments: ["Teclado"], vocals: [] }],
      assignments: { "2026-12-24": ["ana"] }, availability: {}, availabilityBySession: {}
    },
    expandedScheduleDates: new Set(),
    $: selector => nodes[selector],
    updateCultHighlight() {},
    validProfile: () => true,
    scheduleDates: () => ["2026-12-20", "2026-12-24"],
    today: () => "2026-12-01",
    dateLabel: date => date,
    isSunday: date => date === "2026-12-20",
    isManager: () => true,
    isFifthSunday: () => false,
    sessionEnabled: () => true,
    rehearsalTime: () => "08:30",
    periodOpen: () => true,
    memberRoles: member => member.instruments,
    renderTurnTeam: () => element("div", "", "Ana.Silva · Teclado"),
    renderTeamManagement() {},
    element,
    button: (text, className, handler) => {
      const result = element("button", className, text);
      result.addEventListener("click", handler);
      return result;
    },
    document: { createElement: tag => element(tag), createTextNode: text => ({ textContent: text }) },
    Option: function (text, value) { this.textContent = text; this.value = value; }
  };
  vm.createContext(context);
  vm.runInContext(["votingClosedMessage", "renderSchedule"].map(functionSource).join("\n"), context);
  context.renderSchedule();

  const list = nodes["#schedule-dates"];
  const [sunday, special] = list.children;
  const toggle = special.children[0].children[0];
  const details = special.children.find(child => child.className === "schedule-day-details");
  const votes = special.children.find(child => child.className === "schedule-votes");
  assert.equal(toggle.children[0].children[1].textContent, "Culto especial");
  assert.equal(toggle.attributes["aria-controls"], details.id);
  assert.equal(toggle.attributes["aria-expanded"], "false");
  assert.equal(details.hidden, true);
  assert.equal(details.children[1].className, "schedule-turns");
  assert.equal(details.children[1].children[0].textContent, "Ana.Silva · Teclado");
  assert.equal(sunday.children[0].children[1].textContent, "Repertório");
  assert.equal(votes.children[0].children[0].type, "checkbox");

  toggle.click();
  assert.equal(details.hidden, false);
  assert.equal(toggle.attributes["aria-expanded"], "true");
  special.listeners.click({ target: votes.children[0].children[0] });
  assert.equal(details.hidden, false);
  special.listeners.click({ target: { closest: selector => selector.includes(".schedule-day-details") ? details : null } });
  assert.equal(details.hidden, false);
  context.renderSchedule();
  const rerendered = list.children[1];
  assert.equal(rerendered.children.find(child => child.className === "schedule-day-details").hidden, false);
  rerendered.listeners.click({ target: rerendered });
  assert.equal(rerendered.children.find(child => child.className === "schedule-day-details").hidden, true);
  assert.equal(rerendered.children[0].children[0].attributes["aria-expanded"], "false");

  context.isManager = () => false;
  for (const votingClosed of [false, true]) {
    context.schedule.periods["2026-12"] = { locked: false, votingClosed };
    context.renderSchedule();
    const memberDay = list.children[1];
    assert.equal(memberDay.children[0].children[0].disabled, true);
    assert.equal(memberDay.children.find(child => child.className === "schedule-day-details").children.length, 0);
  }
  context.schedule.periods["2026-12"].locked = true;
  context.renderSchedule();
  const published = list.children[1];
  assert.equal(published.children[0].children[0].disabled, false);
  published.children[0].children[0].click();
  assert.equal(published.children.find(child => child.className === "schedule-day-details").hidden, false);
  context.today = () => "2026-12-24";
  context.renderSchedule();
  assert.equal(list.children.length, 2);
  assert.equal(list.children[0].classList?.contains("is-past"), true);
  assert.equal(list.children[1].children[0].children[0].children[0].children[0].textContent, "2026-12-24");
  assert.deepEqual(context.schedule.dates, ["2026-12-24"]);
  context.today = () => "2026-12-25";
  context.renderSchedule();
  assert.equal(list.children.length, 2);
  context.schedule.periods["2026-12"] = { start: "2026-12-01", end: "2026-12-24", locked: false, votingClosed: false };
  context.renderSchedule();
  assert.equal(nodes["#reopen-expired-voting"].hidden, false);
  context.schedule.periods["2026-12"].votingClosed = true;
  context.renderSchedule();
  assert.equal(nodes["#reopen-expired-voting"].hidden, true);
});

test("reabertura de prazo vencido solicita nova data e preserva votos", async () => {
  const closeListener = source.match(/\$\("#close-voting"\)\.addEventListener\("click", async event => \{[\s\S]*?\n\}\);/);
  const expiredListener = source.match(/\$\("#reopen-expired-voting"\)\.addEventListener\("click", \(\) => \{[\s\S]*?\n\}\);/);
  const formListener = source.match(/\$\("#reopen-voting-form"\)\.addEventListener\("submit", async event => \{[\s\S]*?\n\}\);/);
  assert.ok(closeListener && expiredListener && formListener);
  const nodes = {
    "#schedule-month": { value: "2026-12" },
    "#close-voting": { addEventListener: (type, handler) => { nodes.click = handler; } },
    "#reopen-expired-voting": { addEventListener: (type, handler) => { nodes.reopen = handler; } },
    "#reopen-voting-form": { addEventListener: (type, handler) => { nodes.submit = handler; } },
    "#reopen-voting-end": { value: "", min: "" },
    "#reopen-voting-error": { textContent: "" },
    "#reopen-voting-dialog": { showModal() { this.open = true; }, close() { this.open = false; } }
  };
  const context = {
    $: selector => nodes[selector], today: () => "2026-12-18", reopenVotingMonth: "",
    schedule: { periods: { "2026-12": { start: "2026-12-14", end: "2026-12-16", votingClosed: false, locked: false } },
      availabilityBySession: { pessoa: { morning: ["2026-12-20"], evening: [] } } },
    saveAdmin: async mutate => { mutate(context.schedule); return true; },
    runScheduleAction: async (button, pending, message, action) => action(),
    notify() {}
  };
  vm.createContext(context);
  vm.runInContext([functionSource("votingClosedMessage"), functionSource("openVotingDeadlineDialog"), closeListener[0], expiredListener[0], formListener[0]].join("\n"), context);
  const period = context.schedule.periods["2026-12"];
  assert.match(context.votingClosedMessage(period), /16\/12\/2026/);
  nodes.reopen();
  assert.equal(nodes["#reopen-voting-dialog"].open, true);
  assert.equal(nodes["#reopen-voting-end"].min, "2026-12-18");
  assert.equal(period.end, "2026-12-16");
  nodes["#reopen-voting-end"].value = "2026-12-17";
  await nodes.submit({ preventDefault() {}, submitter: {} });
  assert.match(nodes["#reopen-voting-error"].textContent, /a partir de hoje/);
  assert.equal(period.end, "2026-12-16");
  nodes["#reopen-voting-end"].value = "2026-12-22";
  await nodes.submit({ preventDefault() {}, submitter: {} });
  assert.equal(period.end, "2026-12-22");
  assert.equal(period.votingClosed, false);
  assert.equal(nodes["#reopen-voting-dialog"].open, false);
  assert.deepEqual(context.schedule.availabilityBySession.pessoa.morning, ["2026-12-20"]);
  period.votingClosed = true;
  await nodes.click({ currentTarget: {} });
  assert.equal(period.votingClosed, false);
  assert.equal(period.end, "2026-12-22");
  period.end = "2026-12-16";
  await nodes.click({ currentTarget: {} });
  assert.equal(period.votingClosed, true);
  await nodes.click({ currentTarget: {} });
  assert.equal(nodes["#reopen-voting-dialog"].open, true);
});

test("abas de escala mostram uma seção e respeitam o perfil", () => {
  const nodes = {};
  for (const name of ["planning", "dates", "team"]) {
    nodes[`#schedule-panel-${name}`] = { hidden: false };
    nodes[`#schedule-tab-${name}`] = {
      attributes: {}, classList: { toggle(name, active) { this.active = active; } },
      setAttribute(name, value) { this.attributes[name] = value; }
    };
  }
  const context = { scheduleTab: "dates", manager: true, isManager: () => context.manager, $: selector => nodes[selector] };
  vm.createContext(context);
  vm.runInContext(functionSource("setScheduleTab"), context);
  context.setScheduleTab("planning");
  assert.equal(nodes["#schedule-panel-planning"].hidden, false);
  assert.equal(nodes["#schedule-panel-dates"].hidden, true);
  assert.equal(nodes["#schedule-tab-planning"].attributes["aria-pressed"], "true");
  context.setScheduleTab("team");
  assert.equal(nodes["#schedule-panel-team"].hidden, false);
  assert.equal(nodes["#schedule-panel-planning"].hidden, true);
  context.manager = false;
  context.setScheduleTab("team");
  assert.equal(nodes["#schedule-panel-team"].hidden, true);
  assert.equal(nodes["#schedule-panel-dates"].hidden, false);
  assert.equal(nodes["#schedule-tab-dates"].attributes["aria-pressed"], "true");
});

test("escala local da liderança é persistida sem armazenar rascunhos remotos", () => {
  const saved = [];
  const context = {
    apiUrl: "", KEYS: { schedule: "schedule" }, isManager: () => true,
    persist: (key, value) => saved.push({ key, value })
  };
  vm.createContext(context);
  vm.runInContext(functionSource("cacheSchedule"), context);
  const local = { version: 1 };
  context.cacheSchedule(local);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].value, local);
  context.apiUrl = "https://example.com";
  context.cacheSchedule({ version: 2 });
  assert.equal(saved.length, 1);
  context.isManager = () => false;
  context.cacheSchedule({ version: 3 });
  assert.equal(saved.length, 2);
});
