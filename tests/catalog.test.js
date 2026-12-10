"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

test("músicas disponíveis aparecem mesmo se o índice de áudio não responder", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const loadCatalog = source.match(/async function loadCatalog\(\) \{[\s\S]*?\n\}/);
  assert.ok(loadCatalog, "Função de carregamento não encontrada");
  const status = { textContent: "" };
  const timers = new Map();
  let nextTimer = 0;
  const context = {
    AbortController,
    console: { error() {} },
    bundled: [],
    audioIndex: [],
    published: {},
    catalogLoading: true,
    $: () => status,
    currentSong: () => null,
    rebuildCatalog() {},
    renderCatalog() {},
    setTimeout: callback => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: (url, options) => {
      if (url.endsWith("folder-audio.json")) {
        return new Promise((resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(Object.assign(new Error("abortado"), { name: "AbortError" })));
        });
      }
      const data = url.endsWith("folder-songs.json") ? [{ id: "musica" }] :
        url.endsWith("catalog-overrides.json") ? { songs: [], edits: {}, deleted: [] } : [];
      return Promise.resolve({ ok: true, json: async () => data });
    }
  };
  vm.createContext(context);
  vm.runInContext(loadCatalog[0], context);
  const loading = context.loadCatalog();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.bundled[0].id, "musica");
  assert.match(status.textContent, /Carregando/);
  for (const callback of timers.values()) callback();
  await loading;
  assert.equal(context.bundled[0].id, "musica");
  assert.equal(context.catalogLoading, false);
  assert.match(status.textContent, /índice de áudios: tempo de espera esgotado/);
});

test("cache fornece arquivo disponível quando a rede não responde", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "service-worker.js"), "utf8");
  const listeners = {};
  const cached = { cached: true };
  const cache = { match: async () => cached, put: async () => assert.fail("Não deve substituir o cache") };
  const context = {
    URL, AbortController,
    self: {
      registration: { scope: "https://example.test/" },
      location: { origin: "https://example.test" },
      addEventListener: (name, handler) => { listeners[name] = handler; }
    },
    caches: { open: async () => cache },
    setTimeout: callback => { queueMicrotask(callback); return 1; },
    clearTimeout() {},
    fetch: (request, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("tempo esgotado")));
    })
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  let response;
  listeners.fetch({
    request: { method: "GET", url: "https://example.test/data/folder-songs.json", mode: "cors" },
    respondWith: promise => { response = promise; }
  });
  assert.equal(await response, cached);
});
