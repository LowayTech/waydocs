// Waydocs team panel: tasks (create / claim / done), who is on which note (by nickname), and the
// library's notes and folders shared in real time, over Firebase (anonymous auth + Firestore).
// The editor is the wasm app; it publishes the open page on window.LOWAY_NOW, opens
// window.LOWAY_OPEN, and trades files through window.LOWAY_SYNC (src/app/loway.rs).
import { firebaseConfig } from "./loway-config.js";

const V = "10.14.1", CDN = `https://www.gstatic.com/firebasejs/${V}`;
const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
window.LOWAY_SYNC = window.LOWAY_SYNC || { inbox: [], ready: false, push() {} };
const configured = !String(firebaseConfig.apiKey).startsWith("COLE");

const css = `
#lw,#lw *,#lw-btn,#lw-nick,#lw-nick *{box-sizing:border-box}
#lw,#lw-btn,#lw-sbtn,#lw-nick{--bg:#0b0b0c;--bg2:#151517;--fg:#f5f5f6;--mut:#8b8b92;--line:#26262a;--acc:#ececef;--accfg:#0b0b0c;--ok:#4ade80;--okbg:#14301f;--warn:#facc15;--warnbg:#33290a;--bad:#f87171;--badbg:#3a1616;--serif:"Instrument Serif","Cormorant Garamond",Georgia,serif;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
#lw-btn{position:fixed;right:16px;bottom:16px;z-index:20;display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:999px;padding:9px 14px 9px 12px;font:600 13px/1 inherit;background:var(--bg);color:var(--fg);box-shadow:0 4px 18px #0003;cursor:pointer;transition:transform .12s}
#lw-btn:hover,#lw-sbtn:hover{transform:translateY(-1px)}#lw-sbtn{position:fixed;right:16px;bottom:64px;z-index:20;display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:999px;padding:9px 14px;font:600 13px/1 inherit;background:var(--bg);color:var(--fg);box-shadow:0 4px 18px #0003;cursor:pointer;transition:transform .12s}
#lw-btn i{width:8px;height:8px;border-radius:50%;background:#a1a1aa}#lw-btn i.on{background:#22c55e;box-shadow:0 0 0 3px #22c55e33}
#lw-btn b{background:var(--acc);color:var(--accfg);border-radius:999px;padding:2px 7px;font-size:11px}
#lw{position:fixed;top:0;right:0;bottom:0;width:min(400px,100vw);z-index:21;background:var(--bg);color:var(--fg);border-left:1px solid var(--line);box-shadow:-8px 0 32px #0003;display:none;flex-direction:column;font-size:14px;line-height:1.4}
#lw.open{display:flex;animation:lwin .16s ease-out}
@keyframes lwin{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}
#lw header{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line)}
#lw header h1{font-size:16px;margin:0;font-weight:700;flex:1}
#lw .me{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mut);cursor:pointer}
#lw .out{border:1px solid var(--line);background:none;color:var(--mut);border-radius:8px;padding:3px 9px;font:600 12px inherit;cursor:pointer}#lw .x{border:0;background:none;cursor:pointer;font-size:22px;line-height:1;color:var(--mut);padding:0 2px}
#lw nav{display:flex;gap:4px;padding:8px 12px;border-bottom:1px solid var(--line)}
#lw nav button{flex:1;padding:8px;border:0;border-radius:8px;background:none;font:600 13px inherit;color:var(--mut);cursor:pointer}
#lw nav button.on{background:var(--bg2);color:var(--fg)}
#lw main{flex:1;min-height:0;overflow:auto;padding:14px 16px}
#lw form{display:flex;gap:8px;margin-bottom:6px}
#lw input[type=text],#lw-nick input{flex:1;min-width:0;padding:9px 11px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--fg);font:inherit}
#lw input:focus,#lw-nick input:focus{outline:2px solid var(--acc);outline-offset:-1px}
#lw .btn,#lw-nick .btn{border:0;border-radius:9px;padding:8px 13px;background:var(--acc);color:var(--accfg);font:600 12.5px inherit;cursor:pointer}
#lw .btn:hover{filter:brightness(1.08)}
#lw .btn.ghost{background:var(--bg2);color:var(--fg)}#lw .btn.sm{padding:5px 10px;font-size:12px}
#lw .link{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mut);margin:0 0 12px}
#lw .chips{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}
#lw .chip{border:1px solid var(--line);background:none;color:var(--mut);border-radius:999px;padding:4px 10px;font:600 12px inherit;cursor:pointer}
#lw .chip.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
#lw .chip em{font-style:normal;opacity:.65;margin-left:4px}
#lw .card{border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px;background:var(--bg)}
#lw .card.done{opacity:.6}#lw .card.done .t{text-decoration:line-through}
#lw .t{font-weight:600;word-break:break-word}
#lw .m{font-size:12px;color:var(--mut);margin-top:6px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
#lw .row{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}
#lw .tag{border-radius:999px;padding:2px 9px;font-size:11px;font-weight:700;background:var(--bg2);color:var(--mut)}
#lw .tag.me{background:var(--okbg);color:var(--ok)}#lw .tag.free{background:var(--warnbg);color:var(--warn)}#lw .tag.doing{background:var(--bg2);color:var(--fg)}
#lw .av{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;font-size:11px;font-weight:700;color:#fff;flex:none}
#lw .av.lg{width:34px;height:34px;font-size:14px}
#lw .person{display:flex;gap:12px;align-items:center}#lw .person .grow{flex:1;min-width:0}
#lw .person .sn{color:var(--fg);opacity:.8;font-style:italic}#lw .person .n{font-weight:600}#lw .person .w{font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lw .dot{width:9px;height:9px;border-radius:50%;background:#a1a1aa;flex:none}#lw .dot.on{background:#22c55e;box-shadow:0 0 0 3px #22c55e33}
#lw .err{background:var(--badbg);color:var(--bad);border-radius:10px;padding:9px 11px;margin-bottom:12px;font-size:13px}
#lw .setup{background:var(--warnbg);color:var(--warn);border-radius:10px;padding:12px;font-size:13px}
#lw .empty{text-align:center;color:var(--mut);padding:28px 8px}#lw .empty b{display:block;font-size:30px;margin-bottom:6px}
#lw .sync{display:flex;align-items:center;gap:8px;border-top:1px solid var(--line);padding:9px 16px;font-size:12px;color:var(--mut)}
#lw-nick{position:fixed;inset:0;z-index:30;overflow:auto;background:#0a0a0b;color:var(--fg)}
#lw-nick::before{content:"";position:fixed;inset:0;background-image:radial-gradient(#ffffff1f 1px,transparent 1.2px);background-size:26px 26px;-webkit-mask-image:radial-gradient(ellipse at 30% 40%,#000 20%,transparent 75%);mask-image:radial-gradient(ellipse at 30% 40%,#000 20%,transparent 75%);pointer-events:none}
#lw-nick::after{content:"";position:fixed;width:min(760px,90vw);aspect-ratio:1;right:-8vw;bottom:-22vw;border-radius:50%;background:radial-gradient(circle at 34% 30%,#ffffff55 0,#ffffff14 22%,transparent 46%),radial-gradient(#ffffff70 1px,transparent 1.4px) 0 0/9px 9px;-webkit-mask-image:radial-gradient(circle,#000 56%,transparent 71%);mask-image:radial-gradient(circle,#000 56%,transparent 71%);box-shadow:inset -40px -30px 90px #0009;opacity:.85;pointer-events:none}
#lw-nick .wrap{position:relative;z-index:1;min-height:100%;display:grid;grid-template-columns:1.15fr 1fr;align-items:center;gap:40px;max-width:1180px;margin:0 auto;padding:36px 32px}
#lw-nick .wrap.solo{grid-template-columns:1fr;justify-items:center}
#lw-nick .brand{font-size:30px;font-weight:600;line-height:1;letter-spacing:-.04em;margin-bottom:56px;display:flex;align-items:center;gap:12px}#lw-nick .brand img{width:34px;height:34px;border-radius:9px}
#lw-nick .hero h1{margin:0;font-size:clamp(38px,5.2vw,68px);font-weight:600;line-height:1.02;letter-spacing:-.035em}
#lw-nick .hero h1 em{display:block;font:italic 400 clamp(42px,5.8vw,76px)/1 var(--serif);letter-spacing:-.01em;background:linear-gradient(180deg,#fff,#9a9aa2);-webkit-background-clip:text;background-clip:text;color:transparent}
#lw-nick .hero p{margin:22px 0 0;max-width:430px;color:var(--mut);font-size:17px;line-height:1.5;text-align:left}
#lw-nick .box{background:linear-gradient(180deg,#ffffff0d,#ffffff05);border:1px solid #ffffff1c;border-radius:26px;padding:34px 30px 24px;width:min(410px,100%);justify-self:end;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:0 30px 90px #000a,inset 0 1px 0 #ffffff14}
#lw-nick .wrap.solo .box{justify-self:center}
#lw-nick .box h2{margin:0 0 4px;font-size:22px;font-weight:700;letter-spacing:-.02em;text-align:left}
#lw-nick .box h2 em{font:italic 400 26px var(--serif)}
#lw-nick .box p{margin:0 0 20px;color:var(--mut);font-size:14px;text-align:left;line-height:1.45}
#lw-nick label{display:block;font-size:12px;font-weight:600;color:var(--mut);margin:0 0 6px 2px}
#lw-nick input{width:100%;margin-bottom:14px;display:block;height:48px;padding:0 15px;border:1px solid #ffffff1f;border-radius:14px;background:#00000066;color:var(--fg);font:inherit;font-size:15px}
#lw-nick input::placeholder{color:#5d5d65}
#lw-nick input:focus{outline:none;border-color:#ffffff66;box-shadow:0 0 0 3px #ffffff14}
#lw-nick .pw{position:relative}#lw-nick .pw input{padding-right:72px}#lw-nick .pw button{position:absolute;right:6px;top:7px;height:34px;border:0;background:none;color:var(--mut);font:600 12px inherit;cursor:pointer;border-radius:9px;padding:0 10px}#lw-nick .pw button:hover{color:var(--fg)}
#lw-nick .alt{display:block;text-align:center;margin-top:16px;font-size:13px;font-weight:500;color:var(--mut);text-decoration:none}#lw-nick .alt:hover{color:var(--fg)}
#lw-nick .err,#lw-nick .ok{border-radius:12px;padding:10px 12px;margin-bottom:14px;font-size:13px;line-height:1.4}#lw-nick .err{background:var(--badbg);color:var(--bad)}#lw-nick .ok{background:var(--okbg);color:var(--ok)}
#lw-nick .btn{width:100%;height:50px;padding:0;border:0;border-radius:999px;font-size:15px;font-weight:600;cursor:pointer;color:#0b0b0c;background:linear-gradient(180deg,#fff,#c9c9ce);box-shadow:0 10px 28px #ffffff1f,inset 0 -2px 0 #00000014;transition:transform .12s,filter .12s}#lw-nick .btn:hover{transform:translateY(-1px);filter:brightness(1.04)}#lw-nick .btn:disabled{opacity:.6;cursor:default;transform:none}
#lw-nick button,#lw-nick h1,#lw-nick h2,#lw-nick input,#lw-nick select{font-family:inherit}
#lw-nick .box p.foot{margin:22px 0 0;font-size:11.5px;color:#6a6a72;text-align:center}
@media (max-width:900px){#lw-nick .wrap{grid-template-columns:1fr;gap:26px;padding:28px 20px}#lw-nick .brand{margin-bottom:26px}#lw-nick .box{justify-self:center}#lw-nick .hero p{font-size:15px}}
#lw .adm{display:grid;gap:8px;margin-bottom:12px}#lw .adm select,#lw select.sel{padding:8px 10px;border:1px solid var(--line);border-radius:9px;background:var(--bg);color:var(--fg);font:inherit}
#lw .adm input[type=text],#lw .adm input[type=email]{width:100%}
#lw .note{font-size:12px;color:var(--mut);margin:0 0 12px;line-height:1.45}#lw .okmsg{background:var(--okbg);color:var(--ok);border-radius:10px;padding:9px 11px;margin-bottom:12px;font-size:13px}
#lw .mem{display:flex;gap:10px;align-items:center;flex-wrap:wrap}#lw .mem .grow{flex:1;min-width:140px}#lw .mem .n{font-weight:600}#lw .mem .w{font-size:12px;color:var(--mut);word-break:break-all}
#lw .card.off{opacity:.55}#lw nav button{padding:8px 4px;font-size:12.5px}
#lw main.chat{display:flex;flex-direction:column;padding:0}#lw .msgs{flex:1;overflow:auto;padding:14px 16px}#lw main.chat form{margin:0;padding:10px 12px;border-top:1px solid var(--line)}
#lw .msg{display:flex;gap:8px;margin-bottom:10px;align-items:flex-start}#lw .msg .b{background:var(--bg2);border-radius:12px;padding:7px 11px;max-width:100%;min-width:0}#lw .msg.mine{flex-direction:row-reverse}#lw .msg.mine .b{background:var(--acc);color:var(--accfg)}
#lw .msg .n{font-size:11px;font-weight:700;opacity:.75}#lw .msg .tx{white-space:pre-wrap;word-break:break-word}#lw .msg .h{font-size:10.5px;opacity:.6;margin-top:2px}
#lw .msg .del{border:0;background:none;color:inherit;opacity:.5;cursor:pointer;font-size:11px;padding:0 0 0 6px}
#lw .cm .tx{white-space:pre-wrap;word-break:break-word;margin-top:4px}
#lw-carets{position:fixed;inset:0;z-index:15;pointer-events:none;overflow:hidden}
.lwc{position:absolute;left:0;top:0;width:2px;border-radius:1px;transition:transform .14s linear,opacity .15s;will-change:transform}
.lwc b{position:absolute;left:-1px;top:-18px;padding:3px 7px;border-radius:6px 6px 6px 0;font:600 11px/1.1 Inter,system-ui,sans-serif;color:#fff;white-space:nowrap;box-shadow:0 2px 8px #0005}
.lwc.flip b{top:auto;bottom:-18px;border-radius:0 6px 6px 6px}
@media (max-width:640px){#lw{width:100vw;border-left:0}}
`;
document.head.append(Object.assign(document.createElement("style"), { textContent: css }), Object.assign(document.createElement("link"), { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap" }));

const btn = $(`<button id="lw-btn" title="Equipe, tarefas e notas"><i></i><span>Equipe</span><b hidden>0</b></button>`);
const sbtn = $(`<button id="lw-sbtn" title="Planilhas do time" hidden>▦ Planilhas</button>`);
const panel = $(`<aside id="lw"><header><h1>Waydocs</h1><span class="me" title="Sair da conta"></span><button class="out" title="Sair">Sair</button><button class="x" title="Fechar (Esc)">×</button></header><nav><button data-t="tasks" class="on">Tarefas</button><button data-t="chat">Chat</button><button data-t="comments">Comentários</button><button data-t="people">Pessoas</button><button data-t="admin" hidden>Admin</button></nav><main></main><div class="sync"><span class="dot"></span><span class="st">Conectando…</span></div></aside>`);
document.body.append(btn, sbtn, panel);
const main = panel.querySelector("main");
// the wasm editor listens to the whole page for keys and pointer events and keeps the focus: what
// happens inside the panel and the nickname dialog stays there, so typing in them works
for (const el of [panel, btn, sbtn]) for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel", "contextmenu"]) el.addEventListener(t, (e) => { if (e.type !== "keydown" || e.key !== "Escape") e.stopPropagation(); });

let chat = [], comments = [], members = [], admMsg = null, admDraft = { name: "", email: "", role: "editor" };
// No e-mail is kept in this code: who may come in, and who is an administrator, is the `members` collection
// (documents with `active` and `role`: admin | editor | viewer); the Firestore rules read it too.
const ROLES = { editor: "Edita tudo", viewer: "Só leitura" };
const hour = (ts) => { const d = ts?.toDate?.(); return d ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "enviando…"; };
let tab = "tasks", tasks = [], people = [], me = null, err = "", filter = "all", linkNote = true, status = "off", syncing = false;
const online = (p) => Date.now() - (p.ts?.toMillis?.() ?? 0) < 60000;
const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#14b8a6"];
const color = (n) => COLORS[[...String(n)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const av = (n, lg) => `<span class="av ${lg ? "lg" : ""}" style="background:${color(n)}">${esc((n || "?")[0].toUpperCase())}</span>`;
const here = () => window.LOWAY_NOW || {};
// other people's carets with their names, on the line they are editing (like Google Docs): the editor (src/app/loway.rs)
// turns `window.LOWAY_PEERS` into screen positions `window.LOWAY_RECTS`; the tags are drawn here
const caretLayer = $(`<div id="lw-carets"></div>`);
document.body.append(caretLayer);
window.LOWAY_PEERS = []; window.LOWAY_PEERS_INFO = {};
const carets = new Map();
setInterval(() => {
  const rects = Array.isArray(window.LOWAY_RECTS) ? window.LOWAY_RECTS : [], info = window.LOWAY_PEERS_INFO || {}, seen = new Set();
  for (const r of rects) {
    const i = info[r.uid]; if (!i) continue; seen.add(r.uid);
    let el = carets.get(r.uid);
    if (!el) { el = $(`<div class="lwc" style="background:${i.color}"><b style="background:${i.color}">${esc(i.nick)}</b></div>`); caretLayer.append(el); carets.set(r.uid, el); }
    el.style.height = Math.max(14, r.h) + "px"; el.style.transform = `translate(${Math.round(r.x)}px,${Math.round(r.y)}px)`; el.classList.toggle("flip", r.y < 26); el.style.opacity = 1;
  }
  for (const [uid, el] of carets) if (!seen.has(uid)) { el.remove(); carets.delete(uid); }
  if (window.LOWAY_SHEETS) { window.LOWAY_SHEETS = false; sbtn.click(); }
}, 120);

const toggle = (on) => { panel.classList.toggle("open", on); if (on) render(); };
btn.onclick = () => toggle(!panel.classList.contains("open"));
panel.querySelector(".x").onclick = () => toggle(false);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });

panel.querySelectorAll("nav button").forEach((b) => b.onclick = () => { tab = b.dataset.t; panel.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b)); render(); });

// Access is only for the accounts the admin made (scripts/seed-users.mjs): e-mail and password. There is no
// sign-up. First access (or a forgotten password): the e-mail gets a link to set one, with the same answer
// whether the e-mail has an account or not.
const GENERIC_RESET = "Se este e-mail tiver acesso, enviamos um link para criar a senha. Confira a caixa de entrada e o spam.";
const authError = (e) => {
  const c = e?.code || "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-email|missing-password/.test(c)) return "E-mail ou senha incorretos.";
  if (c === "auth/too-many-requests") return "Muitas tentativas. Espere alguns minutos e tente de novo.";
  if (c === "auth/network-request-failed") return "Sem conexão com a internet. Verifique a rede e tente de novo.";
  if (c === "auth/user-disabled") return "Esta conta foi desativada.";
  return "Não foi possível entrar agora. Tente de novo.";
};
function loginDialog({ signIn, reset }) {
  return new Promise((res) => {
    const d = $(`<div id="lw-nick"><div class="wrap">
      <div class="hero"><div class="brand"><img src="favicon-32.png" alt="">Loway</div>
        <h1>Documentos que o time <em>escreve junto.</em></h1>
        <p>Notas, tarefas e conversa em tempo real, num só lugar.</p></div>
      <div class="box">
      <form class="lg"><h2>Entrar</h2><p>Use o e-mail e a senha do seu acesso.</p>
        <label>E-mail</label><input type="email" name="e" placeholder="voce@empresa.com" autocomplete="username" autocapitalize="none" spellcheck="false" required>
        <label>Senha</label><div class="pw"><input type="password" name="p" placeholder="Sua senha" autocomplete="current-password" required><button type="button" class="eye">Mostrar</button></div>
        <div class="err" hidden></div><button class="btn">Entrar</button>
        <a href="#" class="alt">Primeiro acesso ou esqueci a senha</a></form>
      <form class="rs" hidden><h2>Criar <em>senha</em></h2><p>Digite o e-mail do seu acesso. Enviaremos um link para você criar a senha.</p>
        <label>E-mail</label><input type="email" name="r" placeholder="voce@empresa.com" autocomplete="username" autocapitalize="none" spellcheck="false" required>
        <div class="err" hidden></div><div class="ok" hidden></div><button class="btn">Enviar link</button>
        <a href="#" class="alt">Voltar para o login</a></form>
      <p class="foot">Acesso restrito. Peça ao administrador para liberar o seu e-mail.</p></div></div></div>`);
        const lg = d.querySelector(".lg"), rs = d.querySelector(".rs");
    const eye = d.querySelector(".eye"); eye.onclick = () => { const i = lg.querySelector("input[type=password],input[name=p]"); const show = i.type === "password"; i.type = show ? "text" : "password"; eye.textContent = show ? "Ocultar" : "Mostrar"; };
    const show = (el, msg) => { el.hidden = !msg; el.textContent = msg || ""; };
    lg.onsubmit = async (ev) => {
      ev.preventDefault(); const [em, pw] = lg.querySelectorAll("input"), b = lg.querySelector(".btn"), er = lg.querySelector(".err");
      b.disabled = true; b.textContent = "Entrando…"; show(er, "");
      try { const user = await signIn(em.value.trim(), pw.value); d.remove(); res(user); }
      catch (e) { show(er, authError(e)); b.disabled = false; b.textContent = "Entrar"; pw.value = ""; pw.focus(); }
    };
    rs.onsubmit = async (ev) => {
      ev.preventDefault(); const em = rs.querySelector("input"), b = rs.querySelector(".btn"), er = rs.querySelector(".err"), ok = rs.querySelector(".ok");
      b.disabled = true; b.textContent = "Enviando…"; show(er, ""); show(ok, "");
      try { await reset(em.value.trim()); show(ok, GENERIC_RESET); }
      catch (e) {
        // only a failure that is not about this e-mail is told; an unknown e-mail gets the same answer as a known one
        if (e?.code === "auth/network-request-failed" || e?.code === "auth/too-many-requests") show(er, authError(e));
        else show(ok, GENERIC_RESET);
      }
      b.disabled = false; b.textContent = "Enviar link";
    };
    const swap = (toReset) => { lg.hidden = toReset; rs.hidden = !toReset; const i = (toReset ? rs : lg).querySelector("input"); if (toReset && lg.querySelector("input").value) i.value = lg.querySelector("input").value; i.focus(); };
    d.querySelectorAll(".alt").forEach((a, k) => a.onclick = (ev) => { ev.preventDefault(); swap(k === 0); });
    for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel", "contextmenu"]) d.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(d);
    setTimeout(() => lg.querySelector("input").focus(), 50);
  });
}
// A signed-in account the admin has not released (or has switched off): nothing is loaded, only this screen.
function blockedDialog(email, signOutFn) {
  const d = $(`<div id="lw-nick"><div class="wrap solo"><div class="box"><h2>Acesso <em>não liberado</em></h2>
    <p>A conta <b>${esc(email)}</b> não está ativa no Waydocs. Fale com o administrador para liberar o acesso.</p>
    <button class="btn">Sair</button></div></div></div>`);  d.querySelector(".btn").onclick = signOutFn;
  for (const t of ["keydown", "keyup", "keypress", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel"]) d.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(d);
}
function render() {
  // a live update must not eat what is being typed
  const sel = "#lw-new input, #lw-msg input, #lw-msg textarea", inp = main.querySelector(sel), typed = inp?.value || "", had = inp && document.activeElement === inp;
  const box = main.querySelector(".msgs"), stick = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 60, keep = box?.scrollTop;
  draw();
  const n = main.querySelector(sel); if (n && typed) { n.value = typed; if (had) n.focus(); } else if (n && had) n.focus();
  const nb = main.querySelector(".msgs"); if (nb) nb.scrollTop = stick ? nb.scrollHeight : keep ?? 0;
}

function draw() {
  const nOn = people.filter(online).length;
  const b = btn.querySelector("b"); b.hidden = !nOn; b.textContent = nOn;
  btn.querySelector("i").className = status === "on" ? "on" : "";
  panel.querySelector(".st").textContent = { on: syncing ? "Sincronizando alterações…" : "Conectado · tempo real", off: "Conectando…", fail: "Sem conexão com o Firebase" }[status];
  panel.querySelector(".sync .dot").className = "dot" + (status === "on" ? " on" : "");
  panel.querySelector(".me").innerHTML = me ? `${av(me.nick)}@${esc(me.nick)}` : "";
  if (!configured) { main.innerHTML = `<div class="setup"><b>Falta configurar o Firebase.</b><br>Preencha <code>web/loway-config.js</code>.</div>`; return; }
  panel.querySelector('nav [data-t="admin"]').hidden = !me?.admin;
  const e = (err ? `<div class="err">${esc(err)}</div>` : "") + (me && !me.canWrite ? `<div class="setup" style="margin-bottom:12px">Seu perfil é <b>somente leitura</b>: você vê tudo, mas não cria nem edita.</div>` : "");
  main.className = "";
  if (tab === "admin" && me?.admin) {
    const rows = [...members].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)).map((m) => {
      const self = m.role === "admin";
      return `<div class="card ${m.active ? "" : "off"}"><div class="mem">${av(m.name || m.email, true)}<div class="grow"><div class="n">${esc(m.name || "(sem nome)")} ${self ? `<span class="tag me">admin</span>` : m.active ? `<span class="tag me">ativo</span>` : `<span class="tag">desativado</span>`}</div><div class="w">${esc(m.email)}</div></div></div>
        ${self ? "" : `<div class="row"><select class="sel" data-role="${esc(m.email)}">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${m.role === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="btn sm ${m.active ? "ghost" : ""}" data-m="toggle" data-id="${esc(m.email)}">${m.active ? "Desativar" : "Ativar"}</button>
        <button class="btn ghost sm" data-m="resend" data-id="${esc(m.email)}">Enviar e-mail de senha</button>
        <button class="btn ghost sm" data-m="drop" data-id="${esc(m.email)}">Remover</button></div>`}</div>`; }).join("");
    main.innerHTML = `${e}${admMsg ? `<div class="${admMsg.ok ? "okmsg" : "err"}">${esc(admMsg.text)}</div>` : ""}
      <p class="note">Crie o acesso de alguém: a conta é criada e a pessoa recebe um e-mail para definir a própria senha. Ninguém, nem você, vê a senha.</p>
      <form id="lw-adm" class="adm"><input type="text" name="n" placeholder="Nome (apelido que aparece para o time)" maxlength="40" required value="${esc(admDraft.name)}">
        <input type="email" name="m" placeholder="E-mail" autocapitalize="none" spellcheck="false" required value="${esc(admDraft.email)}">
        <select name="r">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${admDraft.role === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="btn">Criar acesso e enviar e-mail</button></form>
      <div class="chips"><span class="chip on">Pessoas<em>${members.length}</em></span></div>${rows || `<div class="empty"><b>👤</b>Nenhum acesso criado ainda.</div>`}`;
    const f = main.querySelector("#lw-adm");
    f.oninput = () => { admDraft = { name: f.n.value, email: f.m.value, role: f.r.value }; };
    f.onsubmit = (ev) => { ev.preventDefault(); admMsg = null; const v = { ...admDraft }; api.addMember(v.name.trim(), v.email.trim().toLowerCase(), v.role); };
    main.querySelectorAll("[data-m]").forEach((x) => x.onclick = () => api.member(x.dataset.m, x.dataset.id));
    main.querySelectorAll("[data-role]").forEach((x) => x.onchange = () => api.member("role", x.dataset.role, x.value));
    return;
  }
  if (tab === "tasks") {
    const f = { all: () => true, free: (t) => !t.assigneeUid && t.status !== "done", mine: (t) => t.assigneeUid === me?.uid && t.status !== "done", done: (t) => t.status === "done" };
    const list = tasks.filter(f[filter]);
    const cur = here();
    main.innerHTML = `${e}<form id="lw-new"><input type="text" placeholder="Nova tarefa…" maxlength="200" required><button class="btn">Criar</button></form>
      ${cur.id ? `<label class="link"><input type="checkbox" ${linkNote ? "checked" : ""}> vincular à nota aberta: <b>${esc(cur.title || "Sem título")}</b></label>` : `<div class="link"></div>`}
      <div class="chips">${[["all", "Todas"], ["free", "Livres"], ["mine", "Minhas"], ["done", "Feitas"]].map(([k, l]) => `<button class="chip ${filter === k ? "on" : ""}" data-f="${k}">${l}<em>${tasks.filter(f[k]).length}</em></button>`).join("")}</div>
      ${list.map(card).join("") || `<div class="empty"><b>✓</b>${filter === "all" ? "Nenhuma tarefa ainda. Crie a primeira acima." : "Nenhuma tarefa nesse filtro."}</div>`}`;
    main.querySelector("#lw-new").onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"); const v = i.value.trim(); if (v) { api.create(v, linkNote && cur.id ? { noteId: cur.id, noteTitle: cur.title || "" } : {}); i.value = ""; } };
    main.querySelector(".link input")?.addEventListener("change", (ev) => { linkNote = ev.target.checked; });
    main.querySelectorAll("[data-f]").forEach((x) => x.onclick = () => { filter = x.dataset.f; render(); });
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
    main.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => openNote(x.dataset.open));
  } else if (tab === "chat") {
    main.className = "chat";
    main.innerHTML = `<div class="msgs">${e}${[...chat].reverse().map((m) => { const mine = m.byUid === me?.uid;
      return `<div class="msg ${mine ? "mine" : ""}">${av(m.by)}<div class="b"><div class="n">${mine ? "você" : "@" + esc(m.by)}</div><div class="tx">${esc(m.text)}</div><div class="h">${hour(m.ts)}${mine ? `<button class="del" data-a="rmChat" data-id="${m.id}" title="Apagar">apagar</button>` : ""}</div></div></div>`; }).join("") || `<div class="empty"><b>💬</b>Nenhuma mensagem ainda. Diga oi para o time.</div>`}</div>
      <form id="lw-msg"><input type="text" placeholder="Mensagem para o time…" maxlength="2000" required autocomplete="off"><button class="btn">Enviar</button></form>`;
    main.querySelector("#lw-msg").onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"), v = i.value.trim(); if (v) { api.say(v); i.value = ""; } };
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
  } else if (tab === "comments") {
    const cur = here(), list = comments.filter((c) => c.noteId === cur.id);
    main.innerHTML = `${e}${cur.id ? `<div class="link">Comentários na nota: <b>${esc(cur.title || "Sem título")}</b></div>
      <form id="lw-msg"><input type="text" placeholder="Comentar esta nota…" maxlength="2000" required autocomplete="off"><button class="btn">Comentar</button></form>
      ${list.map((c) => `<div class="card cm"><div class="m" style="margin:0">${av(c.by)}<b>@${esc(c.by)}</b><span>${hour(c.ts)}</span></div><div class="tx">${esc(c.text)}</div>${c.byUid === me?.uid ? `<div class="row"><button class="btn ghost sm" data-a="rmComment" data-id="${c.id}">Excluir</button></div>` : ""}</div>`).join("") || `<div class="empty"><b>📝</b>Sem comentários nesta nota.</div>`}`
      : `<div class="empty"><b>📄</b>Abra uma nota para ver e escrever comentários.</div>`}`;
    const f = main.querySelector("#lw-msg"); if (f) f.onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"), v = i.value.trim(); if (v) { api.comment(v, cur); i.value = ""; } };
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
  } else {
    const sorted = [...people].sort((a, b) => online(b) - online(a) || (a.nick || "").localeCompare(b.nick || ""));
    main.innerHTML = `${e}${sorted.map((p) => `<div class="card person">${av(p.nick, true)}<div class="grow"><div class="n"><span class="dot ${online(p) ? "on" : ""}"></span> @${esc(p.nick)}${p.uid === me?.uid ? " (você)" : ""}</div>
      <div class="w">${!online(p) ? "offline" : p.noteTitle ? `em “${esc(p.noteTitle)}”${p.noteId === here().id && p.uid !== me?.uid ? " · <b>na mesma nota que você</b>" : ""}` : "online, sem nota aberta"}</div>${online(p) && p.snippet ? `<div class="w sn">✎ ${esc(p.snippet)}</div>` : ""}</div>
      ${online(p) && p.noteId && p.uid !== me?.uid ? `<button class="btn ghost sm" data-open="${esc(p.noteId)}">Abrir</button>` : ""}</div>`).join("") || `<div class="empty"><b>👥</b>Ninguém por aqui ainda.</div>`}`;
    main.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => openNote(x.dataset.open));
  }
}

function openNote(id) { window.LOWAY_OPEN = id; toggle(false); }

function card(t) {
  const mine = t.assigneeUid === me?.uid, free = !t.assigneeUid, done = t.status === "done";
  const who = done ? `<span class="tag">concluída</span>` : free ? `<span class="tag free">livre</span>` : `<span class="tag ${mine ? "me" : "doing"}">${mine ? "com você" : "com @" + esc(t.assigneeNick)}</span>`;
  const acts = [
    free && !done ? `<button class="btn sm" data-a="claim" data-id="${t.id}">Assumir</button>` : "",
    mine && !done ? `<button class="btn sm" data-a="finish" data-id="${t.id}">Concluir</button><button class="btn ghost sm" data-a="release" data-id="${t.id}">Soltar</button>` : "",
    done && (mine || t.createdBy === me?.uid) ? `<button class="btn ghost sm" data-a="reopen" data-id="${t.id}">Reabrir</button>` : "",
    t.noteId ? `<button class="btn ghost sm" data-open="${esc(t.noteId)}">Abrir nota</button>` : "",
    t.createdBy === me?.uid ? `<button class="btn ghost sm" data-a="remove" data-id="${t.id}">Excluir</button>` : "",
  ].join("");
  return `<div class="card ${done ? "done" : ""}"><div class="t">${esc(t.title)}</div>
    <div class="m">${who}${t.assigneeNick && !done ? av(t.assigneeNick) : ""}<span>criada por @${esc(t.createdByNick)}</span>${t.noteTitle ? `<span>· 📄 ${esc(t.noteTitle)}</span>` : ""}</div>
    <div class="row">${acts}</div></div>`;
}

let api = {};
async function start() {
  render();
  if (!configured) return;
  const [{ initializeApp, deleteApp }, { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged, createUserWithEmailAndPassword }, fs] = await Promise.all([
    import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`)]);
  const { collection, doc, getDoc, addDoc, setDoc, updateDoc, deleteDoc, runTransaction, writeBatch, onSnapshot, query, orderBy, serverTimestamp } = fs;
  const app = initializeApp(firebaseConfig), auth = getAuth(app);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  auth.languageCode = "pt-BR"; // the e-mail with the link comes in Portuguese
  // the session is kept by Firebase; signing in again (or out) is seen here
  let user = await new Promise((res) => { const off = onAuthStateChanged(auth, (u) => { off(); res(u); }); });
  if (!user) user = await loginDialog({ signIn: async (mail, pass) => (await signInWithEmailAndPassword(auth, mail, pass)).user, reset: (mail) => sendPasswordResetEmail(auth, mail) });
  const mail = (user.email || "").toLowerCase();
  // who may come in (and who administers) is the `members` collection; the rules check the same document
  let mine = null;
  try { const s = await getDoc(doc(db, "members", mail)); mine = s.exists() ? s.data() : null; } catch (e) { console.warn("waydocs: members", e); }
  const signOutNow = async () => { await signOut(auth); location.reload(); };
  if (!(mine && mine.active === true)) { status = "off"; blockedDialog(mail, signOutNow); return; }
  const admin = mine.role === "admin";
  const nick = (mine.name || user.displayName || mail.split("@")[0]).trim();
  me = { uid: user.uid, nick, mail, admin, canWrite: admin || mine.role === "editor" };
  const leave = async () => { if (confirm("Sair da conta @" + nick + "?")) await signOutNow(); };
  panel.querySelector(".out").onclick = leave;
  panel.querySelector(".me").onclick = leave;
  // signed out in another tab
  onAuthStateChanged(auth, (u) => { if (!u) location.reload(); });  const fail = (e) => { status = "fail"; err = e?.code === "permission-denied" ? "Sem permissão: publique as regras do Firestore (web/firestore.rules)." : e?.code === "auth/operation-not-allowed" ? "Ative o login por e-mail/senha no Firebase (Authentication)." : e?.message || String(e); render(); };
  const guard = (f) => async (...a) => { err = ""; try { if (!me.canWrite) throw new Error("Seu perfil é somente leitura."); await f(...a); } catch (e) { fail(e); } };

  onSnapshot(query(collection(db, "tasks"), orderBy("createdAt", "desc")), (s) => { status = "on"; tasks = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, fail);
  onSnapshot(collection(db, "presence"), (s) => { people = s.docs.map((d) => ({ uid: d.id, ...d.data() })); render(); }, fail);

  // chat and comments fail on their own (e.g. rules not published yet) without taking the rest of the panel down
  const soft = (what) => (e) => { console.warn("waydocs:", what, e); if (e?.code === "permission-denied") { err = `Sem permissão em ${what}: publique a versão mais recente de web/firestore.rules no Firebase.`; render(); } };
  onSnapshot(query(collection(db, "chat"), orderBy("ts", "desc"), fs.limit(150)), (s) => { chat = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })); render(); }, soft("chat"));
  onSnapshot(query(collection(db, "comments"), orderBy("ts", "desc")), (s) => { comments = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })); render(); }, soft("comentários"));

  const t = (id) => doc(db, "tasks", id), stamp = () => ({ updatedAt: serverTimestamp() });
  api = {
    create: guard((title, extra) => addDoc(collection(db, "tasks"), { title, status: "open", assigneeUid: null, assigneeNick: null, createdBy: me.uid, createdByNick: nick, createdAt: serverTimestamp(), ...extra, ...stamp() })),
    // a transaction: two people clicking Assumir at once, only the first gets it
    claim: guard((id) => runTransaction(db, async (tx) => {
      const s = await tx.get(t(id)); if (!s.exists()) throw new Error("Tarefa não existe mais.");
      const d = s.data(); if (d.assigneeUid && d.assigneeUid !== me.uid) throw new Error(`Essa tarefa já está com @${d.assigneeNick}.`);
      tx.update(t(id), { assigneeUid: me.uid, assigneeNick: nick, status: "doing", ...stamp() });
    })),
    release: guard((id) => updateDoc(t(id), { assigneeUid: null, assigneeNick: null, status: "open", ...stamp() })),
    finish: guard((id) => updateDoc(t(id), { status: "done", ...stamp() })),
    reopen: guard((id) => updateDoc(t(id), { status: "doing", ...stamp() })),
    remove: guard((id) => deleteDoc(t(id))),
    say: guard((text) => addDoc(collection(db, "chat"), { text, by: nick, byUid: me.uid, ts: serverTimestamp() })),
    rmChat: guard((id) => deleteDoc(doc(db, "chat", id))),
    comment: guard((text, n) => addDoc(collection(db, "comments"), { text, noteId: n.id, noteTitle: n.title || "", by: nick, byUid: me.uid, ts: serverTimestamp() })),
    rmComment: guard((id) => deleteDoc(doc(db, "comments", id))),
  };

  // spreadsheets: the editor is a separate module, loaded the first time someone opens it
  let sheets = null;
  sbtn.hidden = false;
  sbtn.onclick = async () => { try { sheets ??= (await import("./loway-sheets.js")).init({ db, fs, me, nick }); sheets.open(); } catch (e) { fail(e); } };

  // administration (admins only; the rules refuse anyone else): the people allowed in are documents of `members`
  if (admin) {
    onSnapshot(collection(db, "members"), (s) => { members = s.docs.map((d) => ({ email: d.id, ...d.data() })); render(); }, fail);
    const say = (ok, text) => { admMsg = { ok, text }; render(); };
    const adm = (f) => async (...a) => { try { await f(...a); } catch (e) { say(false, e?.code === "permission-denied" ? "Sem permissão: publique as regras mais recentes (web/firestore.rules)." : e?.code === "auth/network-request-failed" ? "Sem conexão com a internet." : e?.code === "auth/invalid-email" ? "E-mail inválido." : e?.code === "auth/too-many-requests" ? "Muitos envios seguidos. Espere alguns minutos." : e?.message || String(e)); } };
    const pass = () => { const u = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...u)); }; // never shown nor kept: the person sets their own
    const sendLink = (email) => sendPasswordResetEmail(auth, email);
    api.addMember = adm(async (name, email, role) => {
      say(true, "Criando o acesso…");
      if (members.some((m) => m.email === email)) throw new Error("Esse e-mail já está na lista.");
      await setDoc(doc(db, "members", email), { name, email, role: role === "viewer" ? "viewer" : "editor", active: true, createdBy: nick, createdAt: serverTimestamp() });
      // the login itself is made in a second Firebase app, so this admin session stays as it is
      const sec = initializeApp(firebaseConfig, "criar-" + Date.now()), sa = getAuth(sec);
      try { await createUserWithEmailAndPassword(sa, email, pass()); }
      catch (e) { if (e?.code !== "auth/email-already-in-use") { await deleteDoc(doc(db, "members", email)).catch(() => {}); throw e; } }
      finally { try { await signOut(sa); } catch {} try { await deleteApp(sec); } catch {} }
      await sendLink(email);
      admDraft = { name: "", email: "", role: "editor" };
      say(true, `Acesso criado. Enviamos para ${email} um e-mail com o link para criar a senha.`);
    });
    api.member = adm(async (what, email, value) => {
      const r = doc(db, "members", email);
      if (what === "toggle") { const m = members.find((x) => x.email === email); await updateDoc(r, { active: !m?.active }); say(true, m?.active ? `${email} foi desativado: não entra mais.` : `${email} foi ativado.`); }
      else if (what === "role") { await updateDoc(r, { role: value === "viewer" ? "viewer" : "editor" }); say(true, "Perfil atualizado."); }
      else if (what === "resend") { await sendLink(email); say(true, `E-mail com o link de senha enviado para ${email}.`); }
      else if (what === "drop") { if (!confirm(`Remover ${email}? A pessoa perde o acesso na hora.`)) return; await deleteDoc(r); say(true, `${email} removido. Para apagar também o login no Firebase, use scripts/members.mjs purge.`); }
    });
  }

  // notes and folders: the library's files, shared through Firestore (collection "files")
  const S = window.LOWAY_SYNC;
  S.canWrite = me.canWrite;
  const MAX = 700_000; // Firestore's 1 MiB per document, base64 included
  const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const idOf = async (p) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(p)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  // pictures are stored compressed: longest side 1600 px (then 1100), WebP (JPEG where the browser cannot encode it)
  const isPic = (p) => /\.(png|jpe?g|webp|bmp)$/i.test(p);
  async function shrink(bytes) {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return bytes;
    try {
      const img = await createImageBitmap(new Blob([bytes]));
      for (const [side, q] of [[1600, 0.82], [1100, 0.7], [800, 0.6]]) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const blob = await c.convertToBlob({ type: "image/webp", quality: q });
        const out = new Uint8Array(await blob.arrayBuffer());
        if (out.length <= MAX || side === 800) { img.close?.(); return out.length < bytes.length || bytes.length > MAX ? out : bytes; }
      }
    } catch (e) { console.warn("waydocs: não deu para comprimir a imagem", e); }
    return bytes;
  }
  // Coalesce rapid edits per path and flush in batches so out-of-order writes never overwrite newer edits.
  const pending = new Map(), seen = new Map();
  let flushing = false, flushTimer = null;
  const setSyncing = (v) => { if (syncing !== v) { syncing = v; panel.querySelector(".st").textContent = { on: syncing ? "Sincronizando alterações…" : "Conectado · tempo real", off: "Conectando…", fail: "Sem conexão com o Firebase" }[status]; } };
  const flushPush = async () => {
    if (flushing || !pending.size) return;
    flushing = true; setSyncing(true);
    try {
      while (pending.size) {
        const items = [...pending.values()];
        pending.clear();
        const prepared = [];
        for (const f of items) {
          let bytes = f.bytes;
          if (bytes && !f.dir && isPic(f.path) && bytes.length > 150_000) bytes = await shrink(bytes);
          if (bytes && bytes.length > MAX) {
            err = `Arquivo grande demais para sincronizar (> 700 KB): ${f.path}`;
            render();
            continue;
          }
          const gone = !f.dir && !bytes;
          const data = bytes && !f.dir ? b64(bytes) : "";
          const sig = `${f.dir ? "d" : gone ? "x" : "f"}:${data}`;
          if (seen.get(f.path) === sig) continue;
          prepared.push({ f, gone, data, sig, id: await idOf(f.path) });
        }
        // Firestore batches support up to 500 writes each
        for (let i = 0; i < prepared.length; i += 400) {
          const batch = writeBatch(db);
          const slice = prepared.slice(i, i + 400);
          for (const { f, gone, data, id } of slice) {
            batch.set(doc(db, "files", id), { path: f.path, dir: !!f.dir, deleted: gone, data, by: nick, byUid: me.uid, ts: serverTimestamp() });
          }
          await batch.commit();
          for (const { f, sig } of slice) seen.set(f.path, sig);
        }
      }
    } catch (e) { fail(e); }
    finally { flushing = false; setSyncing(pending.size > 0); if (pending.size) scheduleFlush(); }
  };
  const scheduleFlush = () => { if (!flushTimer) flushTimer = setTimeout(() => { flushTimer = null; flushPush(); }, 120); };
  S.push = (list) => {
    if (!me.canWrite) return;
    for (const f of list) pending.set(f.path, f);
    setSyncing(true);
    scheduleFlush();
  };
  onSnapshot(collection(db, "files"), (s) => {
    for (const c of s.docChanges()) {
      if (c.doc.metadata.hasPendingWrites) continue; // my own write, already here
      const d = c.doc.data();
      if (!d?.path) continue;
      const deleted = !!d.deleted || c.type === "removed";
      const data = deleted || d.dir ? "" : (d.data || "");
      const sig = `${d.dir ? "d" : deleted ? "x" : "f"}:${data}`;
      if (seen.get(d.path) === sig) continue;
      seen.set(d.path, sig);
      S.inbox.push({ path: d.path, dir: !!d.dir, bytes: deleted || d.dir ? null : unb64(data), deleted });
    }
    S.ready = true;
  }, fail);

  // presence: what I have open, by nickname; a heartbeat keeps "online" true
  // the caret's place (block and offset) goes too, so the others can show my name on my line
  let last = "", lastAt = 0;
  const keyOf = (n) => `${n.id}|${n.title}|${n.block}|${n.off}|${n.snippet}`;
  const beat = (force) => {
    const n = here(), key = keyOf(n);
    if (!force && key === last && document.hidden) return;
    last = key; lastAt = Date.now();
    setDoc(doc(db, "presence", me.uid), { nick, noteId: n.id || "", noteTitle: n.title || "", block: n.block ?? null, off: n.off ?? 0, snippet: n.snippet || "", ts: serverTimestamp() }).catch(fail);
  };
  beat(true); setInterval(() => beat(false), 20000);
  setInterval(() => { if (keyOf(here()) !== last && Date.now() - lastAt > 350) beat(true); }, 180);
  // who else is on this same note, and where (read by the editor, which answers with screen positions)
  const peers = () => {
    const cur = here(), list = [], info = {};
    for (const p of people) {
      if (p.uid === me.uid || !online(p) || !cur.id || p.noteId !== cur.id || p.block == null) continue;
      list.push({ uid: p.uid, block: p.block, off: p.off || 0 }); info[p.uid] = { nick: p.nick, color: color(p.nick) };
    }
    window.LOWAY_PEERS_INFO = info; window.LOWAY_PEERS = list;
  };
  setInterval(peers, 300);
  document.addEventListener("visibilitychange", () => !document.hidden && beat(true));
  render();
}
start().catch((e) => { status = "fail"; err = e?.code === "auth/operation-not-allowed" ? "Ative o login por e-mail/senha no Firebase (Authentication)." : e?.message || String(e); render(); });
setInterval(() => { const a = document.activeElement; if (panel.classList.contains("open") && !(main.contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) render(); }, 30000);
