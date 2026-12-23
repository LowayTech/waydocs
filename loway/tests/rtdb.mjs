// A small Realtime Database for the tests, with the rules of loway/firebase/database.rules.json read as JavaScript: this
// checks their logic, not Firebase's own reading of them. `ask` is loway-notes.js's `rest`, for one person.
import { readFileSync } from "node:fs";
const { rules } = JSON.parse(readFileSync(new URL("../firebase/database.rules.json", import.meta.url), "utf8"));
String.prototype.matches ??= function (r) { return r.test(this); };
const at = (tree, path) => path.reduce((x, k) => x?.[k], tree) ?? null;
const node = (v) => ({ val: () => v ?? null, exists: () => v != null, child: (k) => node(v?.[k]), isString: () => typeof v === "string", isBoolean: () => typeof v === "boolean", isNumber: () => typeof v === "number" });
const holds = (rule, x) => { try { return new Function(...Object.keys(x), `return ${rule.replaceAll(".replace(", ".replaceAll(")}`)(...Object.values(x)) === true; } catch { return false; } };

/** `told(ids)`: files that changed. */
export function database({ told = () => {}, now = () => Date.now() } = {}) {
  const tree = { files: {}, members: {}, state: {} };
  const ask = (auth) => async (path, { method = "GET", body } = {}) => {
    await 0; if (db.down) throw Object.assign(new Error("fora do ar"), { code: "unavailable" });
    const [top, ...rest] = path.split("/"), key = rest.join("/"), r = rules[top], t = now(), no = () => { db.refused++; throw Object.assign(new Error("403"), { code: "permission-denied" }); };
    const token = auth && { uid: auth.uid, token: { email: auth.email, email_verified: auth.verified } }, stamp = (v) => v && typeof v === "object" ? (v[".sv"] ? t : Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [k, stamp(x)]))) : v;
    if (method === "GET") {
      const x = { auth: token, root: node(tree), now: t, $key: key };
      if (![r[".read"], key && r.$key?.[".read"]].some((q) => q && holds(q, x))) no();
      db.reads++; return structuredClone(key ? at(tree, [top, key]) : Object.keys(tree[top]).length ? tree[top] : null);
    }
    // a PATCH may name what is inside a file (`<id>/v`): the rules look at the file as it would be
    const whole = new Map(); for (const [k, v] of method === "PATCH" ? Object.entries(body) : [[key, body]]) {
      const [own, ...deep] = k.split("/"); if (!deep.length) { whole.set(own, v); continue; }
      const next = whole.get(own) ?? structuredClone(tree[top][own]) ?? {}; let o = next; for (const d of deep.slice(0, -1)) o = o[d] ??= {}; o[deep.at(-1)] = v; whole.set(own, next);
    }
    const list = [...whole]; db.bytes += JSON.stringify(body).length;
    for (const [k, v] of list) {
      const own = r.$id ?? r.$key ?? {}, x = { auth: token, root: node(tree), now: t, $id: db.name?.(k) ?? k, $key: k, data: node(tree[top][k]), newData: node(stamp(v)) };
      if (![r[".write"], own[".write"]].some((q) => q && holds(q, x)) || (v != null && own[".validate"] && !holds(own[".validate"], x))) no();
    }
    for (const [k, v] of list) if (v == null) delete tree[top][k]; else tree[top][k] = stamp(v);
    db.writes++; if (top === "files") told(list.map(([k]) => k)); return null;
  };
  const db = { tree, ask, reads: 0, writes: 0, refused: 0, bytes: 0, down: false };
  return db;
}
export const person = (uid, role = "editor", active = true) => ({ uid, email: `${uid}.x@exemplo.com`, verified: true, member: { active, role, name: uid } });
export const enroll = (db, ...people) => { for (const p of people) db.tree.members[p.email.replaceAll(".", ",")] = p.member; };
