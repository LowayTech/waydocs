// Waydocs: the server side, on Cloudflare Pages (scripts/build-web.sh copies it to `_worker.js`, and `_routes.json`
// sends it only /api/*). Every address wants the Firebase ID token of an active member
// (loway/firebase/firestore.rules), as `Authorization: Bearer`.
//   GET  /api/live the live carets' key (loway/web/loway-live.js): {key, left}, the same for everyone and good for `left` ms.
//                  It comes from LIVE_SECRET, a secret of the Pages project (32 characters or more), and the time.
const PROJECT = "waydocs-e4d1d";

class Refusal extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const root = (env) => `projects/${env.FIREBASE_PROJECT || PROJECT}/databases/(default)/documents`;

/// Only an active member goes on: {token, uid}. Firestore checks the token's signature and applies the rules, which let each
/// person read their own document: the e-mail read here without checking only says which one to ask for.
async function member(request, env) {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(request.headers.get("Authorization") || "")?.[1];
  let email = "", uid = "";
  try { const who = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))); email = who.email.toLowerCase(); uid = who.user_id ?? who.sub; } catch {}
  if (!email || !/^[\w-]{1,128}$/.test(uid)) throw new Refusal(401, "Entre na sua conta.");
  const r = await fetch(`https://firestore.googleapis.com/v1/${root(env)}/members/${encodeURIComponent(email)}`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) throw new Refusal(401, "Sua sessão expirou. Recarregue a página.");
  if (r.status === 403 || r.status === 404) throw new Refusal(403, "Sua conta não tem acesso ao Waydocs.");
  if (!r.ok) throw new Refusal(503, "Não foi possível conferir seu acesso. Tente de novo.");
  if ((await r.json())?.fields?.active?.booleanValue !== true) throw new Refusal(403, "Sua conta não tem acesso ao Waydocs.");
  return { token, uid };
}

/// How long the live carets' key lasts: who is taken off the team follows them for at most this long.
const TURN = 10 * 60 * 1000;
async function live(env) {
  const secret = env.LIVE_SECRET?.trim() ?? "", bytes = (s) => new TextEncoder().encode(s), now = Date.now(), turn = Math.floor(now / TURN);
  if (secret.length < 32) throw new Refusal(503, "Falta configurar o LIVE_SECRET.");
  const mac = await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), bytes(`live:${turn}`));
  return { key: [...new Uint8Array(mac)].map((x) => x.toString(16).padStart(2, "0")).join(""), left: (turn + 1) * TURN - now };
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      if (pathname !== "/api/live") throw new Refusal(404, "Endereço desconhecido.");
      if (request.method !== "GET") throw new Refusal(405, "Método não aceito.");
      await member(request, env);
      return json(await live(env));
    } catch (e) {
      if (e instanceof Refusal) return json({ error: e.message }, e.status);
      console.error("waydocs api:", e?.name);
      return json({ error: "O servidor falhou. Tente de novo." }, 500);
    }
  },
};
