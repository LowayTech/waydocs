import test from "node:test"; import assert from "node:assert/strict";
import { createHash } from "node:crypto"; import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { csp } from "../../scripts/csp.mjs";

const web = new URL("../web/", import.meta.url), rule = (s, name) => s.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1);
const site = (t, files) => { const dir = mkdtempSync(join(tmpdir(), "csp-")); t.after(() => rmSync(dir, { recursive: true })); for (const [f, s] of Object.entries(files)) writeFileSync(join(dir, f), s); return dir; };
const sha = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;

test("only the pages' own scripts run, by hash", (t) => {
  const s = rule(csp(site(t, { "a.html": '<script src="x.js"></script><script>\r\n  one()\r\n</script>', "b.html": '<script type="module">two()</script>', "c.js": "<script>no()</script>" })), "script-src");
  // the browser hashes the text after turning CRLF into LF
  assert.deepEqual(s.filter((x) => x.startsWith("'sha256-")), [sha("\n  one()\n"), sha("two()")]);
  assert.ok(!s.includes("'unsafe-inline'") && !s.includes("'unsafe-eval'") && s.includes("'wasm-unsafe-eval'"));
});

test("no other site frames Waydocs", (t) => assert.deepEqual(rule(csp(site(t, {})), "frame-ancestors"), ["'none'"]));

test("the site's pages fit in the policy", () => {
  const all = csp(web), hosts = rule(all, "script-src").filter((s) => s.startsWith("https://"));
  assert.ok(all.length < 1900, "Cloudflare takes lines of 2000 characters at most");
  for (const f of readdirSync(web).filter((f) => /\.(html|js)$/.test(f))) {
    const s = readFileSync(new URL(f, web), "utf8");
    assert.doesNotMatch(s, /\son(click|load|error|submit|input)=["']/, `${f}: an inline handler does not run`);
    for (const [, from] of s.matchAll(/(?:CDN|ESM) = "(https:\/\/[^"]+)"/g)) assert.ok(hosts.some((h) => from.startsWith(h.replace(/\/$/, ""))), `${f}: ${from}`);
  }
});

test("Cloudflare's visit counter, added to the pages as they are served, is let in", (t) => assert.ok(rule(csp(site(t, {})), "script-src").includes("https://static.cloudflareinsights.com")));
