// The Realtime Database rules of the live carets and presence, against the local emulator: `npm test` here runs it with
// rules.test.mjs. Nothing here touches the real project.
import test, { after, before } from "node:test"; import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails as no, assertSucceeds as yes } from "@firebase/rules-unit-testing";
import { ref, remove, set } from "firebase/database";

const env = await initializeTestEnvironment({ projectId: "demo-waydocs", database: { host: "127.0.0.1", port: 9100, rules: readFileSync(new URL("database.rules.json", import.meta.url), "utf8") } });
const as = (uid, token = {}) => env.authenticatedContext(uid, { email: `${uid}.x@ex.com`, email_verified: true, ...token }).database();
const room = "0a".repeat(32), entry = { n: "Ana" };

before(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled((c) => Promise.all([["ana", "editor", true], ["ver", "viewer", true], ["off", "editor", false]].map(([u, role, active]) => set(ref(c.database(), `members/${u},x@ex,com`), { name: u, role, active }))));
});
after(() => env.cleanup());

for (const at of ["rooms", "team"]) {
  const mine = (db, uid) => ref(db, `${at}/${room}/${uid}`);
  test(`${at}: the team writes its own entry`, async () => {
    await yes(set(mine(as("ana"), "ana"), entry)); await yes(set(mine(as("ver"), "ver"), entry)); await yes(remove(mine(as("ana"), "ana")));
  });
  test(`${at}: nobody else writes, nor over another`, async () => {
    for (const [db, uid] of [[as("fora"), "fora"], [as("off"), "off"], [as("ana", { email_verified: false }), "ana"], [env.unauthenticatedContext().database(), "ana"], [as("ana"), "ver"]]) await no(set(mine(db, uid), entry));
    await no(set(ref(as("ana"), `${at}/note/ana`), entry));
  });
  test(`${at}: one's own entry is always taken away`, async () => {
    await yes(remove(mine(as("off"), "off"))); await no(remove(mine(as("off"), "ver")));
  });
}
