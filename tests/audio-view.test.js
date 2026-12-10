"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

test("áudios locais e publicados exibem identificação e controles apropriados", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const render = source.match(/async function renderAudio\(song\) \{[\s\S]*?\n\}/);
  assert.ok(render);
  const node = (tag, className = "", textContent = "") => ({
    tag, className, textContent, children: [], attributes: {}, listeners: {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; }
  });
  const list = node("div");
  const context = {
    $: selector => selector === "#audio-list" ? list : { hidden: false },
    element: node,
    button: (text, className, handler) => {
      const result = node("button", className, text);
      result.addEventListener("click", handler);
      return result;
    },
    document: { createElement: tag => node(tag) },
    URL: { revokeObjectURL() {}, createObjectURL: () => "blob:local" },
    audioUrls: [], currentId: "song", profile: { role: "admin" },
    audioRequest: async () => [{ id: "local", songId: "song", label: "Voz", blob: {} }],
    audioIndex: [{ folderId: "folder", audioKey: "key", label: "Instrumental", path: "audio/teste.mp3" }],
    notify() {}, confirm: () => false
  };
  vm.createContext(context);
  vm.runInContext(render[0], context);
  await context.renderAudio({ id: "song", folderId: "folder", audioKey: "key" });
  assert.equal(list.children.length, 2);
  const [local, published] = list.children;
  assert.equal(local.children[0].children[1].children[0].textContent, "Voz");
  assert.equal(local.children[0].children[1].children[1].textContent, "Neste dispositivo");
  assert.equal(local.children[0].children[2].attributes["aria-label"], "Remover áudio Voz");
  assert.equal(local.children[1].attributes["aria-label"], "Reproduzir Voz");
  assert.equal(local.children[1].src, "blob:local");
  assert.equal(published.children[0].children[1].children[1].textContent, "Catálogo");
  assert.equal(published.children[0].children.length, 2);
  context.profile.role = "member";
  await context.renderAudio({ id: "song", folderId: "folder", audioKey: "key" });
  assert.equal(list.children[0].children[0].children.length, 2);
});
