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

test("catálogo reúne versões semelhantes sem esconder músicas de artistas distintos", () => {
  const context = {
    CHORD: /\[([A-G](?:#|b)?(?:[^/\]\s]+)?(?:\/[A-G](?:#|b)?)?)\]/g,
    localSongs: [], edits: {}, published: { songs: [], edits: {} }
  };
  vm.createContext(context);
  vm.runInContext(["normalizeText", "catalogWords", "sameCatalogSong", "catalogVersionScore", "uniqueCatalogSongs"]
    .map(functionSource).join("\n"), context);
  const lyric = "[C]Primeira palavra seguida por outras palavras diferentes para criar uma amostra";
  const first = { id: "1", title: "Canção", artist: "", lyrics: lyric };
  const version = { id: "2", title: "CANÇÃO", artist: "", lyrics: lyric.replace("[C]", "[D]") };
  const other = { id: "3", title: "Canção", artist: "", lyrics: "Outra história sem qualquer ligação musical aqui neste exemplo distante" };
  assert.equal(context.uniqueCatalogSongs([first, version, other]).length, 2);
  const artistA = { ...first, artist: "Artista A" };
  const artistB = { ...version, artist: "Artista B" };
  assert.equal(context.uniqueCatalogSongs([artistA, artistB]).length, 2);
  context.edits["2"] = { title: "CANÇÃO" };
  assert.equal(context.uniqueCatalogSongs([first, version])[0].id, "2");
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
  vm.runInContext(["normalizeText", "appendChords", "makeLyrics"].map(functionSource).join("\n"), context);
  const output = node("div");
  context.makeLyrics(output, "Canção Intro C G\n[C]Texto\n[Final]\nPonte para outra ideia", 1, false, "Canção");
  assert.deepEqual(output.children.filter(item => item.className === "lyrics-section").map(item => item.textContent), ["Intro", "[Final]"]);
  assert.equal(output.children.filter(item => item.className === "chord")[0].textContent, "C+1");
  assert.ok(output.children.some(item => item.textContent.includes("Ponte para outra ideia")));
  context.makeLyrics(output, "[Final]\n[C]Texto", 1, true);
  assert.equal(output.children.filter(item => item.className === "lyrics-section")[0].textContent, "[Final]");
  assert.equal(output.children.filter(item => item.className === "chord").length, 0);
});
