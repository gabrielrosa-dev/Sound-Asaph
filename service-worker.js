"use strict";

const CACHE = "sound-asaph-shell-v71";
const ASSETS = ["./", "./index.html", "./styles.css?v=71", "./app.js?v=71", "./config.js",
  "./manifest.webmanifest", "./icons/icon.svg", "./icons/icon-192.png",
  "./icons/icon-512.png", "./data/songs.json", "./data/folder-songs.json",
  "./data/folder-audio.json", "./data/catalog-overrides.json"];
const URLS = new Set(ASSETS.map(asset => new URL(asset, self.registration.scope).href));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("sound-asaph-shell-") && key !== CACHE)
    .map(key => caches.delete(key))).then(() => caches.open(CACHE)).then(cache => Promise.all([
      cache.add("./index.html"),
      cache.add("./styles.css?v=71"),
      cache.add("./app.js?v=71")
    ]))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      (!URLS.has(url.href) && request.mode !== "navigate")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request) ||
      (request.mode === "navigate" ? await cache.match("./index.html") : null);
    const controller = cached ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    } finally {
      if (timeout !== null) clearTimeout(timeout);
    }
  })());
});
