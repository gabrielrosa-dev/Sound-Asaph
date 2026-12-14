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
    tag, className, textContent, children: [], dataset: {},
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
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
      availability,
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
    functionSource("memberRoles"),
    functionSource("rolePriority"),
    functionSource("createScheduleSuggestion"),
    functionSource("renderScheduleSuggestion")
  ].join("\n"), context);
  return context;
}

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

test("gestão unificada diferencia membros da escala e cadastros fora dela", () => {
  const context = {
    adminUsersLoaded: true,
    adminUsersMessage: "3 cadastros carregados.",
    adminUsers: [
      { name: "Ana.Silva", active: true, profile: { id: "ana", instruments: ["Violão"], vocals: [] } },
      { name: "Bia.Souza", active: false, profile: { id: "bia", instruments: ["Teclado"], vocals: [] } },
      { name: "Caio.Lima", active: true, profile: { id: "caio", instruments: ["Baixo"], vocals: [] } }
    ],
    schedule: { members: [{ id: "ana", name: "Ana.Silva", instruments: ["Violão"], vocals: [] }] },
    profile: { role: "admin" },
    $: selector => selector === "#team-management-list" ? list : status,
    element: node,
    button: (text, className) => node("button", className, text),
    memberRoles: member => member.instruments,
    openAdminUserEditor() {},
    setAdminUserActive() {}
  };
  const list = node("div");
  const status = node("p");
  vm.createContext(context);
  vm.runInContext(functionSource("renderTeamManagement"), context);
  context.renderTeamManagement();

  assert.equal(list.children.length, 3);
  assert.equal(list.children[0].children[0].children[0].textContent, "Ana.Silva");
  assert.equal(list.children[0].children[1].textContent, "Na escala");
  assert.equal(list.children[1].children[1].textContent, "Cadastro inativo");
  assert.equal(list.children[2].children[1].textContent, "Cadastro ativo · fora da escala");
  assert.equal(status.textContent, "3 cadastros carregados.");
});
