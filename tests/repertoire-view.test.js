"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

test("repertório apresenta contagem, ordem e ajustes do turno selecionado", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const render = source.match(/function renderSetlist\(\) \{[\s\S]*?\n\}/);
  assert.ok(render);
  const node = (tag, className = "", text = "") => ({
    tag, className, textContent: text, children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const nodes = {
    "#setlist-list": node("div"), "#setlist-count": node("span"),
    "#repertoire-date": { value: "2026-12-13" },
    "#legacy-setlist-list": node("div"), "#legacy-setlist": {}, "#shared-repertoire-legacy": {}
  };
  let entries = [
    { id: "one", transpose: 2, capo: 3 },
    { id: "missing", transpose: 0, capo: 0 }
  ];
  const context = {
    $: selector => nodes[selector],
    element: node,
    button: (text, className) => node("button", className, text),
    repertoireSession: "morning",
    renderSharedProgram() {},
    repertoireEntries: () => entries,
    renderRepertoireChoices() {},
    songs: [{ id: "one", title: "Canção", artist: "Artista", key: "C" }],
    transposeKey: (key, steps) => `${key}+${steps}`,
    profile: { role: "admin" },
    schedule: { repertoires: {} },
    previousRepertoireEntries: () => [],
    setlist: []
  };
  vm.createContext(context);
  vm.runInContext(render[0], context);
  context.renderSetlist();
  assert.equal(nodes["#setlist-count"].textContent, "2 músicas pessoais");
  const [first, second] = nodes["#setlist-list"].children;
  assert.equal(first.children[0].textContent, "01");
  assert.equal(first.children[1].children[0].textContent, "Canção");
  assert.equal(first.children[1].children[1].textContent, "Artista · Tom C+2 · Capo 3");
  assert.match(second.children[1].textContent, /Música indisponível/);
  entries = [];
  context.renderSetlist();
  assert.equal(nodes["#setlist-count"].textContent, "0 músicas pessoais");
  assert.equal(nodes["#setlist-list"].children[0].className, "setlist-empty");
});

test("retorno para escalas só aparece quando o repertório veio de uma data da escala", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const showPage = source.match(/function showPage\(name\) \{[\s\S]*?\n\}/);
  assert.ok(showPage);
  const node = () => ({ hidden: false, classList: { toggle() {} } });
  const nodes = Object.fromEntries([
    "#catalogo", "#song-view", "#schedule-view", "#repertoire-view",
    "#repertoire-back-schedule", "#nav-catalog", "#nav-repertoire", "#nav-schedule"
  ].map(selector => [selector, node()]));
  const context = {
    repertoireReturnToSchedule: true,
    stopScroll() {},
    window: { scrollTo() {} },
    $: selector => nodes[selector]
  };
  vm.createContext(context);
  vm.runInContext(showPage[0], context);

  context.showPage("repertoire");
  assert.equal(nodes["#repertoire-back-schedule"].hidden, false);
  context.showPage("schedule");
  assert.equal(nodes["#repertoire-back-schedule"].hidden, true);
  assert.equal(context.repertoireReturnToSchedule, false);
  context.showPage("repertoire");
  assert.equal(nodes["#repertoire-back-schedule"].hidden, true);
});

test("repertório compartilhado oculta rascunho dos membros e mostra sua função após publicar", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const render = source.match(/function renderSharedProgram\(date, session\) \{[\s\S]*?\n\}/);
  assert.ok(render);
  const node = (tag, className = "", textContent = "") => ({
    tag, className, textContent, children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const nodes = { "#shared-program": node("div"), "#shared-program-list": node("div"), "#shared-occupation": node("p"),
    "#present-shared-program": node("button") };
  const context = {
    $: selector => nodes[selector],
    element: node,
    button: (text, className) => node("button", className, text),
    profile: { id: "ana" },
    isManager: () => false,
    sessionEnabled: () => true,
    songs: [{ id: "song", title: "Canção" }],
    schedule: {
      periods: { "2026-12": { locked: false } },
      occupations: { "2026-12-20": { morning: [{ memberId: "ana", instrument: "Teclado", vocal: "Melodia" }], evening: [] } },
      sharedSongs: { "2026-12-20": { morning: ["song"], evening: [] } }
    }
  };
  vm.createContext(context);
  vm.runInContext(render[0], context);
  context.renderSharedProgram("2026-12-20", "morning");
  assert.equal(nodes["#shared-program"].hidden, true);
  assert.equal(nodes["#shared-program-list"].children.length, 0);
  context.schedule.periods["2026-12"].locked = true;
  context.renderSharedProgram("2026-12-20", "morning");
  assert.equal(nodes["#shared-program"].hidden, false);
  assert.match(nodes["#shared-occupation"].textContent, /Teclado \+ Melodia/);
  assert.equal(nodes["#shared-program-list"].children[0].children[0].textContent, "Canção");
  context.renderSharedProgram("2026-12-20", "evening");
  assert.match(nodes["#shared-occupation"].textContent, /Não escalado/);
});
