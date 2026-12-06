#!/usr/bin/env node
"use strict";

// Servidor estático apenas para testar localmente; o GitHub Pages não o utiliza.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const allowed = new Set(["index.html", "styles.css", "app.js", "config.js", "service-worker.js",
  "manifest.webmanifest", "data", "icons", "musicas"]);
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".mp3": "audio/mpeg", ".mpeg": "audio/mpeg", ".ogg": "audio/ogg",
  ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4" };
const media = new Set([".mp3", ".mpeg", ".ogg", ".wav", ".m4a", ".mp4"]);
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";

http.createServer((request, response) => {
  if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405).end();
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname); }
  catch { return response.writeHead(400).end("URL inválida."); }
  const file = path.resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
  const relative = path.relative(root, file);
  if (relative.startsWith("..") || path.isAbsolute(relative) || !allowed.has(relative.split(path.sep)[0])) {
    return response.writeHead(404).end("Arquivo não encontrado.");
  }
  fs.stat(file, (error, info) => {
    if (error || !info.isFile()) return response.writeHead(404).end("Arquivo não encontrado.");
    const extension = path.extname(file).toLowerCase();
    const headers = { "Content-Type": types[extension] || "application/octet-stream", "Content-Length": info.size };
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    if (media.has(extension)) headers["Accept-Ranges"] = "bytes";
    if (media.has(extension) && request.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (!match || (!match[1] && !match[2]) || info.size === 0) return response.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
      if (!match[1]) {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) return response.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
        start = Math.max(0, info.size - suffix);
      } else {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), end) : end;
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= info.size || end < start) {
        return response.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
      headers["Content-Length"] = end - start + 1;
    }
    response.writeHead(status, headers);
    if (request.method === "HEAD") return response.end();
    const stream = info.size ? fs.createReadStream(file, { start, end }) : fs.createReadStream(file);
    stream.on("error", streamError => { console.error(streamError); response.destroy(streamError); });
    stream.pipe(response);
  });
}).listen(port, host, () => console.log(`Sound-Asaph: http://${host}:${port}`));
