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

test("filtro Músicas inclui apenas categorias fora do hinário, preparação e datas especiais", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(functionSource("matchesCatalogCategory"), context);

  assert.equal(context.matchesCatalogCategory({ category: "repertorio" }, "repertorio"), true);
  assert.equal(context.matchesCatalogCategory({ category: "ADORACAO" }, "repertorio"), true);
  assert.equal(context.matchesCatalogCategory({ category: "hinario" }, "repertorio"), false);
  assert.equal(context.matchesCatalogCategory({ category: "preparacao" }, "repertorio"), false);
  assert.equal(context.matchesCatalogCategory({ category: "datas-especiais" }, "repertorio"), false);
  assert.equal(context.matchesCatalogCategory({ category: "hinario" }, "all"), true);
});

test("catálogo reúne títulos exatamente iguais e prioriza a versão com cifra", () => {
  const context = {
    CHORD: /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g,
    localSongs: [], edits: {}, published: { songs: [], edits: {} }
  };
  vm.createContext(context);
  vm.runInContext(["sameCatalogSong", "catalogVersionScore", "uniqueCatalogSongs"]
    .map(functionSource).join("\n"), context);
  const first = { id: "1", title: "Canção", artist: "Artista A", lyrics: "Texto sem cifra" };
  const version = { id: "2", title: "Canção", artist: "Artista B", lyrics: "[C]Texto com cifra" };
  const other = { id: "3", title: "CANÇÃO", artist: "", lyrics: "[D]Outro título" };
  context.edits["1"] = { lyrics: first.lyrics };
  const result = context.uniqueCatalogSongs([first, version, other]);
  assert.equal(result.length, 2);
  assert.equal(result[0].id, "2");
  assert.equal(result[1].id, "3");
});

test("cifras destacam seções reconhecidas sem confundir [Final] com acorde", () => {
  const node = (tag, className = "", textContent = "") => ({
    tag, className, textContent, children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const context = {
    CHORD: /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g,
    document: { createTextNode: text => node("text", "", text) },
    element: node,
    transposeChord: chord => `${chord}+1`
  };
  vm.createContext(context);
  vm.runInContext(["normalizeText", "appendChords", "appendPlainChordLine", "makeLyrics"].map(functionSource).join("\n"), context);
  const output = node("div");
  context.makeLyrics(output, "Canção Intro C G\n[C]Texto\n[Final]\nPonte para outra ideia", 1, false, "Canção");
  assert.deepEqual(output.children.filter(item => item.className === "lyrics-section").map(item => item.textContent), ["Intro", "[Final]"]);
  assert.equal(output.children.filter(item => item.className === "chord")[0].textContent, "C+1");
  assert.ok(output.children.some(item => item.textContent.includes("Ponte para outra ideia")));
  context.makeLyrics(output, "[Final]\n[C]Texto", 1, true);
  assert.equal(output.children.filter(item => item.className === "lyrics-section")[0].textContent, "[Final]");
  assert.equal(output.children.filter(item => item.className === "chord").length, 0);
});

test("transpõe acordes em linhas simples e introduções sem alterar a letra", () => {
  const node = (tag, className = "", textContent = "") => ({
    tag, className, textContent, children: [],
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const context = {
    CHORD: /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g,
    NOTES: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
    ENHARMONIC: { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E", "E#": "F", "B#": "C" },
    document: { createTextNode: text => node("text", "", text) },
    element: node
  };
  vm.createContext(context);
  vm.runInContext(["normalizeText", "noteIndex", "transposeChord", "appendChords", "appendPlainChordLine", "makeLyrics"]
    .map(functionSource).join("\n"), context);
  const output = node("div");
  context.makeLyrics(output, "Tom: A\nIntro A9 D9 2x\nF#m E D9 (E) |no final\nA letra continua\n[A/C#]Texto", 2, false);
  assert.deepEqual(output.children.filter(item => item.className === "chord").map(item => item.textContent),
    ["B9", "E9", "G#m", "F#", "E9", "(F#)", "B/D#"]);
  const plainText = output.children.map(item => item.textContent).join("");
  assert.match(plainText, /A letra continua/);
  assert.match(plainText, /2x/);
  assert.doesNotMatch(plainText, /Tom: A/);
});

test("mantém colunas dos acordes ao transpor e protege linhas alinhadas de quebra", () => {
  const node = (tag, className = "", textContent = "") => ({
    tag, className, textContent, children: [], classes: {},
    classList: { toggle(name, enabled) { this.owner.classes[name] = enabled; }, owner: null },
    append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; }
  });
  const output = node("div");
  output.classList.owner = output;
  const context = {
    CHORD: /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g,
    NOTES: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"],
    ENHARMONIC: { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E", "E#": "F", "B#": "C" },
    document: { createTextNode: text => node("text", "", text) }, element: node
  };
  vm.createContext(context);
  vm.runInContext(["normalizeText", "noteIndex", "transposeChord", "appendChords", "appendPlainChordLine", "makeLyrics"]
    .map(functionSource).join("\n"), context);
  context.makeLyrics(output, "   [C]     [G]\nUma letra qualquer\n [C]\nOutra frase", 1, false);
  assert.equal(output.children.map(item => item.textContent).join(""), "   C#    G#\nUma letra qualquer\n C#\nOutra frase");
  assert.equal(output.classes["lyrics-aligned"], true);
  context.makeLyrics(output, "[C]Uma letra", 0, false);
  assert.equal(output.classes["lyrics-aligned"], false);
  context.makeLyrics(output, " [C],   [G],\nUma frase", 2, false);
  assert.equal(output.children.map(item => item.textContent).join(""), " D,   A,\nUma frase");
});

test("edição preserva a posição de acordes na primeira linha", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(functionSource("normalizeLyrics"), context);
  assert.equal(context.normalizeLyrics("\n    C    G\nUma frase qualquer\n"), "    [C]    [G]\nUma frase qualquer");
});
