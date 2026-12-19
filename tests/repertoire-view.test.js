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
    "#legacy-setlist-list": node("div"), "#legacy-setlist": {}, "#shared-repertoire-legacy": {}, "#shared-occupation": {}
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
    updateRepertoireSessions: () => true,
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
  assert.equal(nodes["#setlist-count"].textContent, "2 músicas");
  const [first, second] = nodes["#setlist-list"].children;
  assert.equal(first.children[0].textContent, "01");
  assert.equal(first.children[1].children[0].textContent, "Canção");
  assert.equal(first.children[1].children[1].textContent, "Artista · Tom C+2 · Capo 3");
  assert.match(second.children[1].textContent, /Música indisponível/);
  entries = [];
  context.renderSetlist();
  assert.equal(nodes["#setlist-count"].textContent, "0 músicas");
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

test("seleção de tom respeita a tonalidade original e não inventa tom ausente", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const get = name => {
    const match = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
    assert.ok(match);
    return match[0];
  };
  const select = {
    children: [], value: "", disabled: false,
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  };
  const context = {
    NOTES: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
    ENHARMONIC: { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E", "E#": "F", "B#": "C" },
    KEY: /^[A-G](?:#|b)?(?:m|min|maj|sus|dim|aug)?$/,
    Option: function (label, value) { this.label = label; this.value = value; },
    scheduleSupportsSharedKeys: true
  };
  vm.createContext(context);
  vm.runInContext(["noteIndex", "transposeChord", "transposeKey", "configureSharedKeySelect"].map(get).join("\n"), context);
  context.configureSharedKeySelect(select, { key: "Am" }, 3);
  assert.equal(select.children.length, 12);
  assert.equal(select.children[3].label, "Cm");
  assert.equal(select.value, "3");
  context.configureSharedKeySelect(select, { key: "" });
  assert.equal(select.disabled, true);
  assert.match(select.children[0].label, /não informado/);
  context.scheduleSupportsSharedKeys = false;
  context.configureSharedKeySelect(select, { key: "C" });
  assert.equal(select.disabled, true);
  assert.match(select.children[0].label, /Apps Script/);
});

test("modo culto encontra a próxima data publicada do integrante e preserva os dois turnos", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const next = source.match(/function nextAssignedSessions\(fromDate, memberId\) \{[\s\S]*?\n\}/);
  assert.ok(next);
  const context = {
    sessionEnabled: () => true,
    schedule: {
      periods: { "2026-12": { locked: true }, "2027-01": { locked: false } },
      occupations: {
        "2026-12-13": { morning: [{ memberId: "ana" }], evening: [] },
        "2026-12-20": { morning: [{ memberId: "bia" }], evening: [] },
        "2026-12-24": { morning: [{ memberId: "ana" }], evening: [{ memberId: "ana" }] },
        "2027-01-03": { morning: [{ memberId: "ana" }], evening: [] }
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(next[0], context);
  const result = context.nextAssignedSessions("2026-12-18", "ana");
  assert.equal(result.date, "2026-12-24");
  assert.equal(JSON.stringify(result.sessions), JSON.stringify(["morning", "evening"]));
  assert.equal(context.nextAssignedSessions("2026-12-25", "ana"), null);
  assert.equal(context.nextAssignedSessions("2026-12-18", "bia").date, "2026-12-20");
});

test("destaque do modo culto respeita horário do turno, escala publicada e meia-noite", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const get = name => {
    const match = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`));
    assert.ok(match);
    return match[0];
  };
  const context = {
    schedule: {
      periods: { "2026-12": { locked: true } },
      dates: ["2026-12-24"], rehearsalTimes: { "2026-12-24": { morning: "", evening: "18:20" } },
      occupations: {
        "2026-12-20": { morning: [{ memberId: "ana" }], evening: [{ memberId: "bia" }] },
        "2026-12-24": { morning: [{ memberId: "ana" }], evening: [{ memberId: "bia" }] }
      }
    }
  };
  vm.createContext(context);
  vm.runInContext(["validDate", "isSunday", "isFifthSunday", "rehearsalTime", "sessionEnabled", "shouldHighlightCult"].map(get).join("\n"), context);
  const at = (date, time, id) => context.shouldHighlightCult(new Date(`${date}T${time}:00`), id);
  assert.equal(at("2026-12-20", "07:29", "ana"), false);
  assert.equal(at("2026-12-20", "07:30", "ana"), true);
  assert.equal(at("2026-12-20", "10:19", "bia"), false);
  assert.equal(at("2026-12-20", "10:20", "bia"), true);
  assert.equal(at("2026-12-20", "23:59", "ana"), true);
  assert.equal(at("2026-12-21", "00:00", "ana"), false);
  assert.equal(at("2026-12-20", "12:00", "outra"), false);
  assert.equal(at("2026-12-24", "23:00", "ana"), false);
  assert.equal(at("2026-12-24", "17:19", "bia"), false);
  assert.equal(at("2026-12-24", "17:20", "bia"), true);
  context.schedule.periods["2026-12"].locked = false;
  assert.equal(at("2026-12-24", "18:20", "bia"), false);
});

test("modo culto abre o turno único e pede escolha quando há dois", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const listener = source.match(/\$\("#nav-cult"\)\.addEventListener\("click", async \(\) => \{[\s\S]*?\n\}\);/);
  assert.ok(listener);
  const nodes = {
    "#nav-cult": { addEventListener(type, handler) { this.click = handler; } },
    "#cult-date": {}, "#cult-date-label": {}, "#cult-session": {},
    "#cult-dialog": { showModal() { this.opened = true; } }
  };
  let next = { date: "2026-12-20", sessions: ["evening"] };
  const context = {
    $: selector => nodes[selector],
    loadSchedule: async () => true,
    loadPersonal: async () => true,
    scheduleSupportsPersonalSync: true,
    nextAssignedSessions: () => next,
    today: () => "2026-12-18",
    dateLabel: date => date,
    profile: { id: "ana" },
    openCultRepertoire: (date, session) => { context.opened = [date, session]; },
    notify() {}
  };
  vm.createContext(context);
  vm.runInContext(listener[0], context);
  await nodes["#nav-cult"].click();
  assert.deepEqual(context.opened, ["2026-12-20", "evening"]);
  next = { date: "2026-12-24", sessions: ["morning", "evening"] };
  await nodes["#nav-cult"].click();
  assert.equal(nodes["#cult-dialog"].opened, true);
  assert.equal(nodes["#cult-date"].value, "2026-12-24");
  assert.equal(nodes["#cult-session"].value, "morning");
});
