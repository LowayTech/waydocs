// The Content-Security-Policy of the built site, for its _headers: node scripts/csp.mjs <dir>. What the pages load is
// named here, and their inline scripts go in by hash, read from the files as they are published (after the build's
// stamp). An address a page starts loading code from has to be added. Tests: loway/tests/csp.test.mjs.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function csp(dir) {
  dir = dir instanceof URL ? fileURLToPath(dir) : dir;
  const inline = readdirSync(dir).filter((f) => f.endsWith(".html")).sort().flatMap((f) =>
    // the browser hashes a script's text with its line ends as LF
    [...readFileSync(join(dir, f), "utf8").replace(/\r\n?/g, "\n").matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, s]) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`));
  return Object.entries({
    "default-src": "'self'",
    // Firebase; the spreadsheets (Univer); Cloudflare's visit counter, which it adds to the pages it serves; the Realtime Database where WebSocket is blocked, which asks with scripts
    "script-src": ["'self'", "'wasm-unsafe-eval'", ...new Set(inline), "https://www.gstatic.com/firebasejs/", "https://esm.sh", "https://static.cloudflareinsights.com", "https://*.firebaseio.com", "https://*.firebasedatabase.app"].join(" "),
    "style-src": "'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    // the notes' pictures and what the editor asks for can be anywhere
    "img-src": "'self' data: blob: https:",
    "media-src": "'self' data: blob: https:",
    "font-src": "'self' data: blob: https:",
    "connect-src": "'self' data: blob: https: wss:",
    "worker-src": "'self' blob:",
    "object-src": "'none'",
    "base-uri": "'self'",
    "frame-ancestors": "'none'",
  }).map(([name, value]) => `${name} ${value}`).join("; ");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(csp(process.argv[2]));
