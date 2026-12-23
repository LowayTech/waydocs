import assert from "node:assert/strict";
import test from "node:test";
import { follow } from "../web/loway-files.js";

// A Firestore with one collection: `server`, this browser's `cache`, and what an opening costs in reads.
const at = (ms) => ({ toMillis: () => ms });
const make = (over = {}) => {
  const w = { server: new Map(), cache: new Map(), reads: 0, ls: new Set(), kept: new Map(), got: [], opened: 0, failed: null, ...over };
  const doc = ([id, d], pending = false) => ({ id, data: () => ({ ...d, ts: d.ts == null ? null : at(d.ts) }), metadata: { hasPendingWrites: pending || d.ts == null } });
  const hit = (q) => ([, d]) => !q.after || d.ts > q.after;
  const send = (l, list, fromCache) => { const ch = list.filter(([id, d]) => l.last.get(id) !== d).map((x) => ({ type: l.last.has(x[0]) ? "modified" : "added", doc: doc(x) })); for (const [id, d] of l.last) if (!list.some(([k]) => k === id)) ch.push({ type: "removed", doc: doc([id, d]) }); l.last = new Map(list); l.f({ docChanges: () => ch, metadata: { fromCache } }); };
  const fs = {
    collection: () => ({}), where: (_f, _op, v) => ({ after: v.toMillis() }), query: (q, c) => ({ ...q, ...c }), Timestamp: { fromMillis: at },
    getDocsFromCache: async () => ({ size: w.cache.size, docs: [...w.cache].map((x) => doc(x)) }),
    getCountFromServer: async () => { w.reads++; if (w.noCount) throw new Error("unavailable"); return { data: () => ({ count: w.server.size }) }; },
    onSnapshot(q, _o, f) {
      const l = { q, f, last: new Map() }; w.ls.add(l);
      queueMicrotask(() => {
        if (!w.ls.has(l)) return;
        if (!q.after && w.cache.size) send(l, [...w.cache], true);
        if (w.offline) return;
        const list = [...w.server].filter(hit(q)); w.reads += Math.max(1, list.length);
        if (!q.after) for (const id of [...w.cache.keys()]) if (!w.server.has(id)) w.cache.delete(id);
        for (const [id, d] of list) w.cache.set(id, d);
        send(l, list, false);
      });
      return () => w.ls.delete(l);
    },
  };
  const store = { getItem: (k) => w.kept.get(k) ?? null, setItem: (k, v) => w.kept.set(k, v), removeItem: (k) => w.kept.delete(k) };
  w.write = (id, d) => { w.server.set(id, d); for (const l of [...w.ls]) if (hit(l.q)([id, d])) { w.reads++; w.cache.set(id, d); send(l, [...w.server].filter(hit(l.q)), false); } };
  w.open = async () => { w.reads = 0; w.got = []; w.opened = 0; w.ls.clear(); await follow({ fs, db: {}, store, wait: 5, take: (c) => w.got.push(...c.map((x) => `${x.type === "removed" ? "-" : ""}${x.doc.id}`)), ready: () => w.opened++, fail: (e) => { w.failed = e; } }); await new Promise((r) => setTimeout(r, 30)); };
  return w;
};
const HOUR = 3600000, library = () => new Map(Array.from({ length: 300 }, (_, i) => [`f${i}`, { ts: 1000 * HOUR + i * HOUR }]));

test("the first opening reads every file, the next ones only what changed", async () => {
  const w = make({ server: library() });
  await w.open(); assert.deepEqual([w.reads, new Set(w.got).size, w.opened > 0], [300, 300, true]);
  await w.open(); assert.equal(new Set(w.got).size, 300); assert.ok(w.reads <= 3, `${w.reads}`);
  w.server.set("f3", { ts: 2000 * HOUR }); w.server.set("new", { ts: 2000 * HOUR + 1 });
  await w.open(); assert.ok(w.got.slice(300).includes("f3") && w.got.includes("new")); assert.ok(w.reads <= 5, `${w.reads}`);
  w.reads = 0; w.write("f9", { ts: 2001 * HOUR }); assert.equal(w.got.at(-1), "f9"); assert.equal(w.reads, 1);
});

test("a file the server lost, or one missing here, brings everything again", async () => {
  const w = make({ server: library() }); await w.open();
  w.server.delete("f5"); await w.open(); assert.ok(w.got.includes("-f5")); assert.ok(w.reads >= 299);
  await w.open(); assert.ok(w.reads <= 3, "and once is enough");
  w.cache.delete("f7"); await w.open(); assert.ok(w.got.includes("f7"));
});

test("a first reading cut short is not taken for the whole library", async () => {
  const w = make({ server: library(), cache: new Map([["f1", { ts: HOUR }]]), offline: true });
  await w.open(); assert.deepEqual([w.got, w.opened > 0], [["f1"], true]);
  w.offline = false; await w.open(); assert.equal(new Set(w.got).size, 300);
});

test("offline, or without the count, what is kept opens the library", async (t) => {
  t.mock.method(console, "warn", () => {});
  const w = make({ server: library() }); await w.open();
  w.offline = true; await w.open(); assert.deepEqual([new Set(w.got).size, w.opened, w.reads], [300, 1, 0]);
  w.offline = false; w.noCount = true; await w.open(); assert.deepEqual([new Set(w.got).size, w.failed], [300, null]); assert.ok(w.reads <= 3);
});

test("a write of this browser still on its way does not count as the newest", async () => {
  const w = make({ server: library() }); await w.open();
  w.cache.set("mine", { ts: null }); w.server.set("mine", { ts: 3000 * HOUR }); w.server.set("f2", { ts: 2999 * HOUR });
  await w.open(); assert.ok(w.got.slice(301).includes("f2") && w.got.slice(301).includes("mine"));
});

test("a newer file kept here on its own does not hide an older change that never came", async () => {
  const w = make({ server: library() }); await w.open();
  const f1 = { ts: 1300 * HOUR }, f2 = { ts: 1301 * HOUR }; w.server.set("f1", f1); w.server.set("f2", f2); w.cache.set("f2", f2);
  await w.open(); assert.ok(w.got.slice(300).includes("f1")); assert.equal(w.cache.get("f1"), f1); assert.ok(w.reads <= 5, `${w.reads}`);
  // cut off before the server answered: the point stays where it was
  const f4 = { ts: 1400 * HOUR }, f5 = { ts: 1401 * HOUR }; w.server.set("f4", f4); w.server.set("f5", f5); w.cache.set("f5", f5);
  w.offline = true; await w.open(); w.offline = false; await w.open(); assert.ok(w.got.slice(300).includes("f4"));
});
test("a file dated years ahead does not hide what changes after it", async () => {
  const w = make({ server: library() }); w.server.set("x", { ts: 253e12 }); await w.open();
  w.server.set("f3", { ts: 2000 * HOUR }); await w.open(); assert.equal(w.cache.get("f3").ts, 2000 * HOUR);
  // a point an older version kept
  w.kept.set("waydocs.files.point", "253000000000000"); w.server.set("f4", { ts: 2001 * HOUR }); await w.open(); assert.equal(w.cache.get("f4").ts, 2001 * HOUR);
});
