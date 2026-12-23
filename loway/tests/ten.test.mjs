// Ten people typing into one note at once, over the stand-in for the Realtime Database: node --test loway/tests/ten.test.mjs
import test from "node:test"; import assert from "node:assert/strict"; import { createHash } from "node:crypto";
import { filesSync } from "../web/loway-sync.js"; import { store, unpack } from "../web/loway-notes.js";
import { database, enroll, person as who } from "./rtdb.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), idOf = async (p) => createHash("sha1").update(p).digest("hex");
const bytes = (s) => new TextEncoder().encode(s), text = (b) => new TextDecoder().decode(b), PATH = "W/Teste.md";

async function write({ people, words, sameLine }) {
  let clock = 0, seed = 7; const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647, lag = () => sleep(5 + 10 * chance());
  const pages = new Map(), docs = new Map(), refused = new Set();
  const db = database({ now: () => ++clock, told: (ids) => { for (const k of ids) docs.set(k, structuredClone(db.tree.files[k])); const news = ids.map((k) => [k, docs.get(k)]); for (const p of pages.values()) p.queue = p.queue.then(lag).then(() => p.see(news)); } });
  const person = (uid) => {
    const inbox = [], files = new Map(), known = new Map(), p = who(uid); enroll(db, p);
    const fs = store({ docs: known, pause: 15, ask: async (...a) => { await lag(); try { return await db.ask(p)(...a); } finally { await lag(); } }, fs: {}, db: 0 });
    const y = filesSync({ db: 0, fs, uid, nick: uid, inbox: () => inbox, give: (f) => inbox.push(f), idOf, wait: 0, again: 100, online: () => true, onStuck: ({ error }) => { if (error?.code === "permission-denied") refused.add(error.code); } });
    // as `follow` does: the file as it is kept, and never one older than what this page has
    const see = (list, type = "modified") => y.snapshot(list.filter(([id, d]) => d.v >= (known.get(id)?.v ?? 0)).map(([id, d]) => { known.set(id, d); return { type, id, doc: { data: () => unpack(d) } }; }));
    pages.set(uid, { see, queue: Promise.resolve() }); see([...docs], "added");
    const me = { y, files, take() { for (const f of inbox.splice(0)) if (f.bytes && !f.dir) files.set(f.path, text(f.bytes)); }, write(t) { files.set(PATH, t); y.push([{ path: PATH, dir: false, bytes: bytes(t) }]); } };
    me.take(); return me;
  };
  const first = person("u0");
  first.write(sameLine ? "linha unica\n" : Array.from({ length: people }, (_, i) => `paragrafo ${i}\n\n`).join(""));
  await first.y.idle(); await sleep(50); first.take();
  const all = [first, ...Array.from({ length: people - 1 }, (_, i) => person(`u${i + 1}`))], typed = [];
  await Promise.all(all.map(async (p, i) => {
    for (let k = 0; k < words; k++) {
      await sleep(40 + 80 * chance()); p.take();
      const lines = p.files.get(PATH).split("\n"), tag = `[p${i}w${k}]`;
      lines[sameLine ? 0 : lines.findIndex((l) => l.startsWith(`paragrafo ${i}`))] += ` ${tag}`; typed.push(tag); p.write(lines.join("\n"));
    }
  }));
  const saved = () => text(Uint8Array.from(atob(unpack([...docs.values()].find((d) => d.path === PATH)).data), (c) => c.charCodeAt(0)));
  // until every page has what the database has
  for (let i = 0; i < 200; i++) { await Promise.all(all.map((p) => p.y.idle())); await sleep(60); all.forEach((p) => p.take()); if (all.every((p) => p.files.get(PATH) === saved()) && typed.every((t) => saved().includes(t))) break; }
  return { final: saved(), typed, screens: all.map((p) => p.files.get(PATH)), refused: [...refused] };
}

for (const [name, sameLine] of [["each on a paragraph of their own", false], ["all on one line", true]])
  test(`ten people at once, ${name}: nothing is lost or doubled, and nobody is told they may not write`, async (t) => {
    t.mock.method(console, "warn", () => {});
    const { final, typed, screens, refused } = await write({ people: 10, words: 6, sameLine });
    assert.deepEqual(typed.filter((w) => final.split(w).length !== 2), []);
    assert.ok(screens.every((s) => s === final)); assert.deepEqual(refused, []);
  });
