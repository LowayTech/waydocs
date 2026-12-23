// The Firestore rules, against the local emulator: `npm install && npm test` here. What the app writes goes through,
// what would let someone in, pass for another or stop the others does not. Nothing here touches the real project.
import test, { after, beforeEach } from "node:test"; import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
import { initializeTestEnvironment, assertFails as no, assertSucceeds as yes } from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch } from "firebase/firestore";

setLogLevel("silent");
const env = await initializeTestEnvironment({ projectId: "demo-waydocs", firestore: { host: "127.0.0.1", port: 8181, rules: readFileSync(new URL("firestore.rules", import.meta.url), "utf8") } });
const as = (uid, token = {}) => env.authenticatedContext(uid, { email: `${uid}@ex.com`, email_verified: true, ...token }).firestore();
const [adm, ana, bia, ver, off, ext] = ["adm", "ana", "bia", "ver", "off", "ext"].map((u) => as(u)), anon = env.unauthenticatedContext().firestore();
const ts = serverTimestamp(), idOf = (p) => createHash("sha1").update(p).digest("hex"), HTML = '"><img src=x onerror=x>', year = (y) => Timestamp.fromDate(new Date(`${y}-01-01`));
const file = (who, over = {}) => ({ path: "W/a.md", dir: false, deleted: false, data: "b2k=", by: who, byUid: who, ts, ...over });
const put = (db, who, over = {}) => { const f = file(who, over); return setDoc(doc(db, "files", idOf(String(f.path))), f); };
const task = (who, over = {}) => ({ title: "Revisar", status: "open", assigneeUid: null, assigneeNick: null, createdBy: who, createdByNick: who, createdAt: ts, updatedAt: ts, ...over });
const sheet = (who, over = {}) => ({ name: "Vendas", data: "", createdBy: who, by: who, byUid: who, ts, ...over });
const said = (who, over = {}) => ({ text: "oi", by: who, byUid: who, ts, ...over });
const here = (who, over = {}) => ({ nick: who, noteId: "W/a.md", noteTitle: "a", block: 1, off: 0, snippet: "oi", ts, pointer: null, ...over });
const raw = (f) => env.withSecurityRulesDisabled((c) => f(c.firestore()));

beforeEach(async () => {
  await env.clearFirestore();
  await raw(async (d) => {
    for (const [u, role] of [["adm", "admin"], ["ana", "editor"], ["bia", "editor"], ["ver", "viewer"], ["off", "editor"]]) await setDoc(doc(d, "members", `${u}@ex.com`), { name: u, email: `${u}@ex.com`, role, active: u !== "off" });
    await setDoc(doc(d, "files", idOf("W/a.md")), file("ana")); await setDoc(doc(d, "tasks", "t"), task("ana")); await setDoc(doc(d, "sheets", "s"), sheet("ana")); await setDoc(doc(d, "chat", "c"), said("ana"));
  });
});
after(() => env.cleanup());

test("only active members with a confirmed e-mail come in", async () => {
  for (const db of [anon, off, ext, as("x", { email: "ana@ex.com", email_verified: false }), as("x", { email: "ana@ex.com", email_verified: undefined })]) {
    await no(getDocs(collection(db, "files"))); await no(getDocs(collection(db, "chat")));
  }
  await no(getDoc(doc(as("x", { email: "ana@ex.com", email_verified: false }), "members", "ana@ex.com"))); // what the API asks (loway/api/worker.js)
  await yes(getDoc(doc(off, "members", "off@ex.com"))); await yes(getDocs(collection(ver, "files")));
});
test("who administers is the admin's to say", async () => {
  await no(updateDoc(doc(ana, "members", "ana@ex.com"), { role: "admin" })); await no(setDoc(doc(ana, "members", "z@ex.com"), { role: "admin", active: true }));
  await no(getDocs(collection(ana, "members"))); await no(updateDoc(doc(adm, "members", "adm@ex.com"), { role: "viewer" }));
  await yes(setDoc(doc(adm, "members", "z@ex.com"), { name: "Zé", email: "z@ex.com", role: "editor", active: true, createdBy: "adm", createdAt: ts })); await yes(updateDoc(doc(adm, "members", "z@ex.com"), { active: false }));
});
test("files: what the app writes", async () => {
  await yes(put(bia, "bia")); await yes(put(bia, "bia", { path: "W/Pasta com espaço/ação v1.2 ... fim.md", data: "" })); await yes(put(bia, "bia", { path: "W/P", dir: true, data: "" }));
  await yes(put(bia, "bia", { deleted: true, data: "", to: "W/b.md" })); await yes(put(bia, "bia", { path: "W/.quiet/trash/x.md" }));
  await yes(put(bia, "bia", { path: "W/foto.png", data: "A".repeat(933_336) })); // 700 KB, the app's limit, in base64
  const batch = writeBatch(bia); for (let i = 0; i < 200; i++) batch.set(doc(bia, "files", idOf(`W/${i}.md`)), file("bia", { path: `W/${i}.md` })); await yes(batch.commit());
  await yes(runTransaction(bia, async (tx) => { const r = doc(bia, "files", idOf("W/a.md")); await tx.get(r); tx.set(r, file("bia")); }));
  await yes(deleteDoc(doc(adm, "files", idOf("W/a.md"))));
});
test("files: what would stop the others, or pass for them", async () => {
  for (const over of [{ data: 12345 }, { data: "%%%" }, { data: null }, { data: "A".repeat(960_004) }, { ts: year(9999) }, { ts: year(2020) }, { ts: null }, { byUid: "ana" }, { by: "adm" }, { dir: "x" }, { deleted: 1 }, { to: 1 }, { lixo: "x" },
    ...["../../x.md", "W/../x.md", "/W/x.md", "W//x.md", "W/./x.md", "W/", "..", "W/x\n/../y.md", "x".repeat(2001), 7].map((path) => ({ path }))]) await no(put(bia, "bia", over));
  const { ts: _, ...undated } = file("bia"); await no(setDoc(doc(bia, "files", idOf("W/a.md")), undated));
  await no(setDoc(doc(bia, "files", HTML), file("bia"))); await no(put(ver, "ver")); await no(deleteDoc(doc(bia, "files", idOf("W/a.md"))));
});
test("tasks", async () => {
  await yes(addDoc(collection(bia, "tasks"), task("bia", { noteId: "W/a.md", notePath: "W/a.md", noteTitle: "a" }))); const t = doc(bia, "tasks", "t");
  for (const x of [{ createdBy: "bia" }, { title: "outro" }, { status: "x" }, { assigneeUid: "ver", assigneeNick: "ver" }, { assigneeUid: "bia", assigneeNick: "adm" }, { status: "done", updatedAt: year(2099) }]) await no(updateDoc(t, { updatedAt: ts, ...x }));
  await yes(updateDoc(t, { assigneeUid: "bia", assigneeNick: "bia", status: "doing", updatedAt: ts })); await yes(updateDoc(t, { status: "done", updatedAt: ts }));
  await yes(updateDoc(doc(ana, "tasks", "t"), { status: "doing", updatedAt: ts })); // reopened by who made it
  await no(updateDoc(doc(adm, "tasks", "t"), { assigneeUid: "adm", assigneeNick: "adm", updatedAt: ts })); await yes(updateDoc(t, { assigneeUid: null, assigneeNick: null, status: "open", updatedAt: ts }));
  await no(deleteDoc(t)); await yes(deleteDoc(doc(ana, "tasks", "t")));
  await no(setDoc(doc(bia, "tasks", HTML), task("bia"))); for (const over of [{ title: "x".repeat(201) }, { title: "" }, { createdByNick: "adm" }, { createdBy: "ana" }, { noteTitle: 1 }, { x: 1 }]) await no(addDoc(collection(bia, "tasks"), task("bia", over)));
});
test("sheets", async () => {
  await yes(addDoc(collection(bia, "sheets"), sheet("bia"))); const s = doc(bia, "sheets", "s");
  await yes(updateDoc(s, { data: "A".repeat(900_000), by: "bia", byUid: "bia", ts })); await yes(updateDoc(s, { name: "Outro", by: "bia", byUid: "bia", ts }));
  await no(updateDoc(s, { createdBy: "bia", by: "bia", byUid: "bia", ts })); await no(updateDoc(s, { data: 1, by: "bia", byUid: "bia", ts })); await no(deleteDoc(s));
  await no(setDoc(doc(bia, "sheets", HTML), sheet("bia"))); await no(addDoc(collection(ver, "sheets"), sheet("ver"))); await yes(deleteDoc(doc(ana, "sheets", "s")));
});
test("chat and comments", async () => {
  const note = { noteId: "W/a.md", notePath: "W/a.md", noteTitle: "a" };
  await yes(addDoc(collection(bia, "chat"), said("bia"))); await yes(addDoc(collection(bia, "comments"), said("bia", note)));
  for (const over of [{ by: "adm" }, { byUid: "ana" }, { ts: year(2099) }, { text: "x".repeat(2001) }, { text: "" }, { x: 1 }]) { await no(addDoc(collection(bia, "chat"), said("bia", over))); await no(addDoc(collection(bia, "comments"), said("bia", { ...note, ...over }))); }
  await no(setDoc(doc(bia, "chat", HTML), said("bia"))); await no(updateDoc(doc(bia, "chat", "c"), { text: "x" })); await no(deleteDoc(doc(bia, "chat", "c"))); await yes(deleteDoc(doc(adm, "chat", "c")));
});
test("presence and preferences", async () => {
  const p = doc(ver, "presence", "ver"), { pointer: _, ...still } = here("ver");
  await yes(setDoc(p, here("ver"), { merge: true })); await yes(setDoc(p, { ...still, block: null, noteId: "", noteTitle: "", snippet: "" }, { merge: true }));
  // left by an older version: other fields, and a pointer
  await raw((d) => setDoc(doc(d, "presence", "ver"), { nick: "ver", antigo: 1, pointer: { at: 1 } })); await yes(setDoc(p, still, { merge: true })); await yes(setDoc(p, here("ver"), { merge: true }));
  for (const over of [{ nick: "adm" }, { snippet: "x".repeat(900_000) }, { ts: year(2099) }, { pointer: { a: 1 } }, { x: 1 }, { block: "x" }]) await no(setDoc(p, here("ver", over), { merge: true }));
  await no(setDoc(doc(bia, "presence", "ana"), here("bia")));
  await yes(setDoc(doc(ver, "prefs", "ver"), { lang: "pt", v: 2, ts })); await no(setDoc(doc(ver, "prefs", "ver"), { lang: "x".repeat(21), v: 2, ts })); await no(getDoc(doc(bia, "prefs", "ver")));
});
test("a member without a name uses the one the page makes up, and spaces around a name don't count", async () => {
  await raw(async (d) => { await setDoc(doc(d, "members", "ana@ex.com"), { role: "editor", active: true }); await setDoc(doc(d, "members", "bia@ex.com"), { name: " Bia ", role: "editor", active: true }); });
  await yes(addDoc(collection(ana, "chat"), said("ana"))); await yes(addDoc(collection(bia, "chat"), said("bia", { by: "Bia" })));
});
