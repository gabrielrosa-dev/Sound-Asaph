"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSong, pdfLines } = require("../scripts/import-folder-songs");

test("importação preserva as colunas e separadores originais dos acordes", () => {
  const song = parseSong("Exemplo.txt", "Exemplo\n     C    G/B\nUma frase qualquer\n  Am7   F\nOutra frase qualquer");
  assert.equal(song.lyrics, "Exemplo\n     [C]    [G/B]\nUma frase qualquer\n  [Am7]   [F]\nOutra frase qualquer");
  assert.equal(parseSong("Exemplo.txt", "    C    G\nUma frase qualquer").lyrics, "    [C]    [G]\nUma frase qualquer");
});

test("extração PDF usa as coordenadas horizontais de acordes e letra", () => {
  const item = (str, x, y, width) => ({ str, transform: [1, 0, 0, 1, x, y], width });
  const items = [
    item("C", 40, 100, 5), item("G", 65, 100, 5),
    item("Uma", 25, 90, 15), item("frase", 45, 90, 25),
    item("Am", 30, 80, 10), item("F", 65, 80, 5),
    item("Outra", 25, 70, 25), item("frase", 55, 70, 25)
  ];
  assert.deepEqual(pdfLines(items), ["   C    G", "Uma frase", " Am     F", "Outra frase"]);
});

test("extração PDF mantém espaços explícitos e une fragmentos contíguos", () => {
  const item = (str, x, width) => ({ str, transform: [1, 0, 0, 1, x, 10], width });
  const [line] = pdfLines([item("Uma frase", 0, 20), item(" ", 20, 2), item("fi", 22, 4), item("nal", 26, 6)]);
  assert.match(line, /^Uma frase +final$/);
});
