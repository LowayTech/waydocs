// Waydocs team panel: tasks (create / claim / done), who is on which note (by nickname), and the
// library's notes and folders shared in real time, over Firebase (anonymous auth + Firestore).
// The editor is the wasm app; it publishes the open page on window.LOWAY_NOW, opens
// window.LOWAY_OPEN, and trades files through window.LOWAY_SYNC (src/app/loway.rs).
import { firebaseConfig } from "./loway-config.js?v=__BUILD__";
import { filesSync } from "./loway-sync.js?v=__BUILD__";

const V = "10.14.1", CDN = `https://www.gstatic.com/firebasejs/${V}`;
const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
window.LOWAY_SYNC = window.LOWAY_SYNC || { inbox: [], ready: false, push() {} };
const configured = !String(firebaseConfig.apiKey).startsWith("COLE");

// Quiet's components and tokens come from quiet-ui.css (app.html); here only how the panel is laid out:
// version history's drawer (src/history/drawer.rs), a Popover under the header, 8 off the window's edges.
const css = `
#lw{position:fixed;top:calc(56px + env(safe-area-inset-top));right:8px;bottom:calc(8px + max(env(safe-area-inset-bottom),var(--lw-kb,0px)));width:min(400px,calc(100vw - 16px));z-index:21;display:none;flex-direction:column;overflow:hidden}
#lw.open{display:flex;animation:lwin .15s ease-out}
@keyframes lwin{from{transform:translateY(-4px);opacity:0}to{transform:none;opacity:1}}
#lw header{flex:none;display:flex;flex-direction:column;gap:10px;padding:14px 14px 8px}
#lw header .top{display:flex;align-items:center;gap:8px}
#lw header h1{flex:1;min-width:0;margin:0;font-size:15px;line-height:22px;font-weight:600}
#lw .me:not([hidden]){display:inline-flex;align-items:center;gap:6px;min-width:0;font-size:14px;font-weight:500;cursor:default}
#lw .me bdi{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lw main{flex:1;min-height:0;overflow-y:auto;padding:6px 14px 14px;display:flex;flex-direction:column;gap:12px}#lw main>*{flex-shrink:0}#lw main>.msgs{flex-shrink:1}
#lw form{flex:none;display:flex;gap:8px}
#lw .q-seg{overflow-x:auto;overflow-y:hidden;scrollbar-width:none}#lw .q-seg::-webkit-scrollbar{display:none}#lw .q-seg>button{flex:1 0 auto}
#lw .link{display:flex;align-items:center;gap:8px;font-size:12px;line-height:16px;color:var(--q-muted-fg);min-width:0}
#lw .link b{font-weight:500;color:var(--q-fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#lw .list{display:flex;flex-direction:column;gap:8px}
#lw .q-card.done{opacity:.6}#lw .q-card.done .t{text-decoration:line-through}#lw .q-card.off{opacity:.5}
#lw .t{font-weight:500;line-height:20px}
#lw .m{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;line-height:16px;color:var(--q-muted-fg)}
#lw .m .q-icon{width:12px;height:12px}
#lw .row{display:flex;gap:6px;flex-wrap:wrap}
#lw .who{display:flex;gap:10px;align-items:center;min-width:0}#lw .who .grow{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
#lw .who .n{display:flex;align-items:center;gap:6px;font-weight:500;line-height:20px;min-width:0}
#lw .who .w{font-size:12px;line-height:16px;color:var(--q-muted-fg);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#lw .who .w b{font-weight:500;color:var(--q-fg)}
#lw .who .sn{font-style:italic}
#lw .adm{flex-direction:column;gap:8px}
#lw main.chat{padding:0}#lw .msgs{flex:1;min-height:0;overflow-y:auto;padding:6px 14px 14px;display:flex;flex-direction:column;gap:14px}#lw main.chat form{padding:12px;border-top:1px solid var(--q-border)}
#lw .msg{display:flex;gap:8px;align-items:flex-start}#lw .msg .b{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
#lw .msg .h{display:flex;align-items:center;gap:6px}#lw .msg .n{font-size:13px;font-weight:500}#lw .msg .h .q-caption{flex:1}
#lw .tx{white-space:pre-wrap;overflow-wrap:anywhere;line-height:20px}
#lw .sync{flex:none;display:flex;align-items:center;gap:8px;border-top:1px solid var(--q-border);padding:12px 14px}
#lw-carets{position:fixed;inset:0;z-index:15;pointer-events:none;overflow:hidden}
.lw-pointer{color:var(--q-tint-fg);position:absolute;top:0;left:0;filter:drop-shadow(0 1px 2px #0003);will-change:transform}
.lw-pointer span{position:absolute;left:14px;top:19px;background:currentColor;padding:5px 9px;border-radius:3px 9px 9px 9px}
.lw-pointer b{display:block;max-width:128px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;color:var(--q-bg);font:600 12px/1.25 var(--q-font)}
.lw-pointer.left span{left:auto;right:18px;border-radius:9px 3px 9px 9px}
.lw-pointer.above span{top:auto;bottom:100%;border-radius:9px}
.lwc{position:absolute;left:0;top:0;width:2px;border-radius:1px;background:var(--q-tint-fg);transition:transform .06s linear,opacity .15s;will-change:transform}
.lwc b{position:absolute;left:-1px;top:-18px;padding:3px 6px;border-radius:4px 4px 4px 0;background:var(--q-tint-fg);color:var(--q-bg);font:500 11px/1.1 var(--q-font);white-space:nowrap;box-shadow:var(--q-shadow-sm)}
.lwc.flip b{top:auto;bottom:-18px;border-radius:0 4px 4px 4px}
#lw-nick{position:fixed;inset:0 0 var(--lw-kb,0px);z-index:30;overflow:auto;background:var(--q-bg)}
#lw-nick .wrap{min-height:100%;display:grid;place-items:center;padding:32px 22px}
#lw-nick .wrap.login{grid-template-columns:minmax(0,640px) minmax(0,440px);justify-content:center;padding:0}
/* a entrada é uma cena só, clara ou escura conforme a escolha: a pilha e o formulário no mesmo fundo */
#lw-nick.wd-login{background:radial-gradient(ellipse 70% 90% at 35% 50%,light-dark(var(--q-bg),var(--q-window)),light-dark(var(--q-window),var(--q-bg)) 70%)}
#lw-nick>.wd-theme{position:absolute;top:max(12px,env(safe-area-inset-top));right:12px;z-index:1}
/* no campo em uso, um feixe corre pela borda: branco no escuro, preto no claro */
@property --lw-turn{syntax:"<angle>";inherits:false;initial-value:0deg}
#lw-nick.wd-login .q-field:focus{border-color:transparent;background:linear-gradient(light-dark(var(--q-bg),var(--q-window)),light-dark(var(--q-bg),var(--q-window))) padding-box,conic-gradient(from var(--lw-turn),light-dark(rgb(10 10 10 / .14),rgb(255 255 255 / .18)) 60%,light-dark(rgb(10 10 10 / .6),rgb(255 255 255 / .7)) 80%,light-dark(#0a0a0a,#fff) 85%,light-dark(rgb(10 10 10 / .14),rgb(255 255 255 / .18))) border-box;box-shadow:0 0 16px light-dark(rgb(10 10 10 / .12),rgb(255 255 255 / .16));animation:lw-run 2s linear infinite}
@keyframes lw-run{to{--lw-turn:360deg}}
@media(prefers-reduced-motion:reduce){#lw-nick .q-field:focus{animation:none!important}}
#lw-nick .login .box{width:min(calc(100% - 44px),332px);margin:24px 0}
#lw-nick .wrap:not(.login) .sky{display:none}
#lw-nick .sky{width:100%;display:grid;place-items:center;overflow:hidden}
#lw-nick canvas{width:min(100%,95vh,920px);aspect-ratio:1;height:auto;cursor:grab;touch-action:none}
#lw-nick canvas:active{cursor:grabbing}
@media(max-width:760px){
  #lw-nick .wrap.login{grid-template-columns:1fr;grid-template-rows:auto auto;align-content:center;padding:16px 0}
  #lw-nick canvas{width:min(58vw,30vh);min-width:140px}
  #lw-nick .login .box{margin:28px 0}
}
#lw-nick .box{width:min(100%,332px);min-width:0;overflow-wrap:anywhere}
#lw-nick form{display:flex;flex-direction:column;gap:16px}
#lw-nick img{display:block;margin:0 auto 8px;width:44px;height:44px;border-radius:10px}
#lw-nick h2{margin:0 0 8px;font-size:24px;line-height:32px;text-align:center;font-weight:600}
#lw-nick em{font-style:normal}
#lw-nick p{margin:0}
#lw-nick .q-label{margin-bottom:12px}
#lw-nick .pw{position:relative}
#lw-nick .pw .q-field{padding-right:76px}
#lw-nick .eye{position:absolute;right:6px;top:50%;transform:translateY(-50%)}
#lw-nick .eye:active{top:50%}
#lw-nick .q-btn.primary{margin-top:8px}#lw-nick footer .q-btn.primary{margin-top:0}
#lw-nick .alt{align-self:center;color:var(--q-muted-fg)}
#lw-nick .ok{color:var(--q-success-fg);line-height:1.5}
#lw-nick .q-dialog h2{margin:0;font-size:18px;line-height:28px;font-weight:500}#lw-nick .q-dialog p{margin-top:8px}
@media (max-width:640px){#lw{top:calc(56px + env(safe-area-inset-top));left:8px;width:auto}#lw header{padding:12px 12px 8px}#lw main{padding:6px 12px 12px}#lw .msgs{padding:6px 12px 12px}}
`;
document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
// The on-screen keyboard: how much of the page it covers (iOS does not shrink the layout viewport for it), so the
// panel, the login and the sheets end above it and what is typed stays in sight. Pinch zoom is not a keyboard.
{ const vv = window.visualViewport;
  if (vv) { const set = () => document.documentElement.style.setProperty("--lw-kb", (vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))) + "px");
    vv.addEventListener("resize", set); vv.addEventListener("scroll", set); set(); } }

// Avatar::tinted (src/design/status.rs): the name's hash picks one of the chip colours; the carets take its text colour
const tint = (n) => { let h = 0; for (const c of String(n ?? "").trim()) h = (Math.imul(h, 31) + c.codePointAt(0)) >>> 0; return h % 9; };
const av = (n, size = "") => `<span class="q-avatar ${size} t${tint(n)}">${esc([...String(n || "?")][0].toUpperCase())}</span>`;
// Quiet's icons (assets/icons, Nucleo UI Outline 18 and the project's own), drawn the way src/design/base.rs draws them
const ICONS = {
  x: '<line x1="14" y1="4" x2="4" y2="14"/><line x1="4" y1="4" x2="14" y2="14"/>',
  file: '<line x1="5.75" y1="6.75" x2="7.75" y2="6.75"/><line x1="5.75" y1="9.75" x2="12.25" y2="9.75"/><line x1="5.75" y1="12.75" x2="12.25" y2="12.75"/><path d="M2.75,14.25V3.75c0-1.105,.895-2,2-2h5.586c.265,0,.52,.105,.707,.293l3.914,3.914c.188,.188,.293,.442,.293,.707v7.586c0,1.105-.895,2-2,2H4.75c-1.105,0-2-.895-2-2Z"/><path d="M15.16,6.25h-3.41c-.552,0-1-.448-1-1V1.852"/>',
};
const icon = (n, body = ICONS[n]) => `<svg class="q-icon" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const empty = (title, hint = "") => `<div class="q-empty"><b>${title}</b>${hint ? `<span>${hint}</span>` : ""}</div>`;
const notice = (text, tone = "") => `<div class="q-notice"><span class="q-dot ${tone}"></span><div>${text}</div></div>`;
const panel = $(`<aside id="lw" class="q-ui q-popover q-raised"><header><div class="top"><h1>Waydocs</h1><span class="me" hidden></span><button class="out q-btn ghost" title="Sair">Sair</button><button class="x q-btn ghost xs square" title="Fechar (Esc)">${icon("x")}</button></div>
  <nav class="q-seg" role="tablist"><button role="tab" data-t="tasks" aria-selected="true">Tarefas</button><button role="tab" data-t="chat">Chat</button><button role="tab" data-t="comments">Comentários</button><button role="tab" data-t="people">Pessoas</button><button role="tab" data-t="admin" hidden>Admin</button></nav></header>
  <main class="q-scroll"></main><div class="sync"><span class="q-dot muted"></span><span class="st q-caption">Conectando…</span></div></aside>`);
document.body.append(panel);
const main = panel.querySelector("main");
// the wasm editor listens to the whole page for keys and pointer events and keeps the focus: what
// happens inside the panel and the nickname dialog stays there, so typing in them works
for (const el of [panel]) for (const t of ["keydown", "keyup", "keypress", "beforeinput", "input", "paste", "copy", "cut", "compositionstart", "compositionupdate", "compositionend", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel", "contextmenu"]) el.addEventListener(t, (e) => { if (e.type !== "keydown" || e.key !== "Escape") e.stopPropagation(); });

let chat = [], comments = [], members = [], admMsg = null, admDraft = { name: "", email: "", role: "editor" };
// No e-mail is kept in this code: who may come in, and who is an administrator, is the `members` collection
// (documents with `active` and `role`: admin | editor | viewer); the Firestore rules read it too.
const ROLES = { editor: "Edita tudo", viewer: "Só leitura" };
const hour = (ts) => { const d = ts?.toDate?.(); return d ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "enviando…"; };
let notesMoved = true, moving = false, tab = "tasks", tasks = [], people = [], me = null, err = "", filter = "all", linkNote = true, status = "off";
// The lists of the tabs, by tab: read from Firestore the first time the tab is seen (start()), and none before that.
const lists = {}, coming = new Set();
// two heartbeats of the Firestore presence and some slack
const online = (p) => Date.now() - (p.ts?.toMillis?.() ?? 0) < 150000;
const here = () => window.LOWAY_NOW || {};
// The note as the others know it: by its path. Its id is this browser's own, and another one may give the same
// file a different id. What was saved by id before (comments, tasks) is still found by it.
const spot = () => { const n = here(); return n.path ? { ...n, id: n.path } : n; };
// Renamed since, it is found under the name it has now (`whereIs`: loway-sync.js).
let whereIs = (path) => path;
const sameNote = (x, n) => !!n.id && (x.notePath ? whereIs(x.notePath) === n.path : x.noteId === n.id);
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
    if (!el) { el = $(`<div class="lwc t${i.tint}"><b>${esc(i.nick)}</b></div>`); caretLayer.append(el); carets.set(r.uid, el); }
    el.style.height = Math.max(14, r.h) + "px"; el.style.transform = `translate(${Math.round(r.x)}px,${Math.round(r.y)}px)`; el.classList.toggle("flip", r.y < 26); el.style.opacity = 1;
  }
  for (const [uid, el] of carets) if (!seen.has(uid)) { el.remove(); carets.delete(uid); }
  if (window.LOWAY_SHEETS) { window.LOWAY_SHEETS = false; window.LOWAY_OPEN_SHEETS?.(); }
  // the editor's look (src/app/loway.rs), for quiet-ui.css
  if (typeof window.LOWAY_DARK === "boolean") { const look = window.LOWAY_DARK ? "dark" : "light"; if (document.documentElement.dataset.quiet !== look) { document.documentElement.dataset.quiet = look; dispatchEvent(new Event("quiet-look")); } }
}, 40);

const toggle = (on) => { panel.classList.toggle("open", on); if (on) { window.LOWAY_CLOSE_AI?.(); render(); } };
// The team button is drawn on the editor canvas. Its click callback runs
// after pointerdown, so the same press must not reopen a dismissed panel.
let dismissedByPress = false;
document.addEventListener("pointerdown", e => {
  dismissedByPress = panel.classList.contains("open") && !e.composedPath().includes(panel);
  if (dismissedByPress) toggle(false);
}, true);
document.addEventListener("keydown", () => { dismissedByPress = false; }, true);
window.LOWAY_TOGGLE_TEAM = () => {
  if (!dismissedByPress) toggle(!panel.classList.contains("open"));
  dismissedByPress = false;
};
window.LOWAY_CLOSE_TEAM = () => toggle(false);
panel.querySelector(".x").onclick = window.LOWAY_CLOSE_TEAM;
document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggle(false); });

panel.querySelectorAll("nav button").forEach((b) => b.onclick = () => { tab = b.dataset.t; panel.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-selected", x === b)); render(); });

// Only admins invite members. Password recovery never reveals account membership.
const GENERIC_RESET = "Se este e-mail tiver acesso, enviamos um link para redefinir a senha. Confira a caixa de entrada e o spam.";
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
    const d = $(`<div id="lw-nick" class="q-ui wd-login"><div class="wrap login"><div class="sky" aria-hidden="true"><canvas></canvas></div>
      <div class="box">
      <form class="lg"><h2>Entrar no Waydocs</h2>
        <div><label class="q-label" for="lw-e">E-mail</label><input class="q-field" id="lw-e" type="email" name="e" placeholder="voce@empresa.com" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
        <div><label class="q-label" for="lw-p">Senha</label><div class="pw"><input class="q-field" id="lw-p" type="password" name="p" placeholder="Sua senha" autocomplete="current-password" required><button type="button" class="eye q-btn ghost xs">Mostrar</button></div></div>
        <div class="err q-field-error" role="alert" hidden></div><button class="btn q-btn primary block">Entrar</button>
        <a href="#" class="alt q-btn link">Esqueci a senha</a></form>
      <form class="rs" hidden><img src="favicon.svg" alt="Loway"><h2>Redefinir senha</h2><p class="q-label muted">Digite o e-mail da sua conta para receber um link de redefinição de senha.</p>
        <div><label class="q-label" for="lw-r">E-mail</label><input class="q-field" id="lw-r" type="email" name="r" placeholder="voce@empresa.com" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
        <div class="err q-field-error" role="alert" hidden></div><div class="ok" role="status" hidden></div><button class="btn q-btn primary block">Enviar link</button>
        <a href="#" class="alt q-btn link">Voltar para o login</a></form>
      </div></div></div>`);
    if (window.wdTheme) d.prepend(window.wdTheme.toggle()); // sem o seletor, o login segue funcionando
    const stack = new AbortController();
    const lg = d.querySelector(".lg"), rs = d.querySelector(".rs");
    const eye = d.querySelector(".eye"); eye.onclick = () => { const i = lg.querySelector("input[type=password],input[name=p]"); const show = i.type === "password"; i.type = show ? "text" : "password"; eye.textContent = show ? "Ocultar" : "Mostrar"; };
    const show = (el, msg) => { el.hidden = !msg; el.textContent = msg || ""; };
    lg.onsubmit = async (ev) => {
      ev.preventDefault(); const [em, pw] = lg.querySelectorAll("input"), b = lg.querySelector(".btn"), er = lg.querySelector(".err");
      b.disabled = true; b.textContent = "Entrando…"; show(er, "");
      try { const user = await signIn(em.value.trim(), pw.value); stack.abort(); d.remove(); res(user); }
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
    window.wdTheme?.mark();
    import("./doc-stack.js?v=__BUILD__")
      .then(({mount}) => mount(d.querySelector("canvas"), stack.signal))
      .catch(() => { if (!stack.signal.aborted) d.querySelector(".wrap").classList.remove("login"); });
    setTimeout(() => lg.querySelector("input").focus(), 50);
  });
}
// A signed-in account the admin has not released (or has switched off): nothing is loaded, only this screen.
// `error`: the answer never came, which says nothing about the account
// `confirm`: the account's e-mail was never confirmed (the rules let no such account in): it sends the password's link, which
// confirms it. Not a plain confirmation link: that one would also let in a stranger who signed up with this address first.
function blockedDialog(email, signOutFn, error, confirm) {
  // Firestore's free day starts over at midnight in California
  const back = () => { const h = +new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" }).format(), t = new Date(Date.now() + (24 - h) * 3600_000); t.setMinutes(0, 0, 0); return t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const [title, text] = confirm ? ["Confirme <em>seu e-mail</em>", `Para proteger as notas do time, precisamos confirmar que <b>${esc(email)}</b> é seu. Envie o link, defina a senha por ele e entre de novo.`]
    : !error ? ["Acesso <em>não liberado</em>", `A conta <b>${esc(email)}</b> não está ativa no Waydocs. Fale com o administrador para liberar o acesso.`]
    : error.code === "resource-exhausted" ? ["Limite diário <em>atingido</em>", `O banco de dados chegou ao limite gratuito de hoje. O Waydocs volta por volta das ${back()}. O que você escreveu e ainda não foi enviado continua guardado neste navegador.`]
    // out of quota, Firestore may only say it is unavailable
    : navigator.onLine === false ? ["Sem <em>conexão</em>", "Não foi possível conferir seu acesso. Verifique a internet e tente de novo."]
    : ["O banco <em>não respondeu</em>", `Não foi possível conferir seu acesso. Tente de novo em instantes. Se for o limite gratuito do dia, ele zera por volta das ${back()}.`];
  const d = $(`<div id="lw-nick" class="q-ui"><div class="wrap solo"><div class="box q-dialog small q-raised"><div><h2>${title}</h2>
    <p>${text}</p><p class="ok" role="status" hidden></p></div>
    <footer>${confirm ? `<button class="send q-btn outline">Enviar link</button>` : ""}<button class="btn q-btn primary">${error ? "Tentar de novo" : "Sair"}</button></footer></div></div></div>`);  d.querySelector(".btn").onclick = error ? () => location.reload() : signOutFn;
  if (confirm) d.querySelector(".send").onclick = async (ev) => {
    const b = ev.currentTarget, ok = d.querySelector(".ok"); b.disabled = true;
    try { await confirm(); ok.textContent = "Link enviado. Confira a caixa de entrada e o spam."; } catch (e) { b.disabled = false; ok.textContent = e?.code === "auth/too-many-requests" ? "Muitos envios seguidos. Espere alguns minutos." : "Não foi possível enviar agora. Tente de novo."; }
    ok.hidden = false;
  };
  for (const t of ["keydown", "keyup", "keypress", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "wheel"]) d.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(d);
}
// Live updates (every line a person moves to) come in bursts: draw at most once per
// frame, never while the panel is shut (opening it draws), and keep the list where the reader had scrolled it.
let drawing = 0;
function render() {
  if (!panel.classList.contains("open")) return;
  if (!drawing) drawing = requestAnimationFrame(() => { drawing = 0; renderNow(); });
}
function renderNow() {
  const top = main.scrollTop;
  // a live update must not eat what is being typed
  const sel = "#lw-new input, #lw-msg input, #lw-msg textarea", inp = main.querySelector(sel), typed = inp?.value || "", had = inp && document.activeElement === inp;
  const box = main.querySelector(".msgs"), stick = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 60, keep = box?.scrollTop;
  draw();
  const n = main.querySelector(sel); if (n && typed) { n.value = typed; if (had) n.focus(); } else if (n && had) n.focus();
  const nb = main.querySelector(".msgs"); if (nb) nb.scrollTop = stick ? nb.scrollHeight : keep ?? 0;
  main.scrollTop = top;
}

let syncing = false, unsaved = false; // unsaved: a write did not get to the server (it is being tried again)
function updatePresence() {
  const nOn = people.filter(online).length;
  if (window.LOWAY_ONLINE !== nOn) {
    window.LOWAY_ONLINE = nOn;
    window.LOWAY_ONLINE_CHANGED = true;
  }
  panel.querySelector(".st").textContent = unsaved ? "Há mudanças ainda não salvas" : { on: syncing ? "Sincronizando alterações…" : "Conectado · " + nOn + " online", off: "Conectando…", fail: "Sem conexão com o Firebase" }[status];
  panel.querySelector(".sync .q-dot").className = "q-dot " + (unsaved ? "destructive" : { on: "success", off: "muted", fail: "destructive" }[status] || "muted");
}

function draw() {
  if (Object.hasOwn(lists, tab)) { const read = lists[tab]; delete lists[tab]; read(); }
  updatePresence();
  const mine = panel.querySelector(".me"); mine.hidden = !me; mine.innerHTML = me ? `${av(me.nick, "xs")}<bdi>@${esc(me.nick)}</bdi>` : "";
  if (!configured) { main.innerHTML = notice(`<b>Falta configurar o Firebase.</b><br>Preencha <code>loway/web/loway-config.js</code>.`); return; }
  panel.querySelector('nav [data-t="admin"]').hidden = !me?.admin;
  const e = (err ? notice(esc(err), "destructive") : "") + (me && !me.canWrite ? notice(`Seu perfil é <b>somente leitura</b>: você vê tudo, mas não cria nem edita.`) : "");
  main.className = "";
  if (tab === "admin" && me?.admin) {
    const rows = [...members].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)).map((m) => {
      const self = m.role === "admin";
      return `<div class="q-card small ${m.active ? "" : "off"}"><div class="who">${av(m.name || m.email, "lg")}<div class="grow"><div class="n">${esc(m.name || "(sem nome)")} ${self ? `<span class="q-badge success">admin</span>` : m.active ? `<span class="q-badge success">ativo</span>` : `<span class="q-badge">desativado</span>`}</div><div class="w">${esc(m.email)}</div></div></div>
        ${self ? "" : `<div class="row"><select class="q-field sm" style="width:auto" data-role="${esc(m.email)}">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${m.role === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="q-btn tool ${m.active ? "outline" : "primary"}" data-m="toggle" data-id="${esc(m.email)}">${m.active ? "Desativar" : "Ativar"}</button>
        <button class="q-btn outline tool" data-m="resend" data-id="${esc(m.email)}">Enviar e-mail de senha</button>
        <button class="q-btn destructive tool" data-m="drop" data-id="${esc(m.email)}">Remover</button></div>`}</div>`; }).join("");
    main.innerHTML = `${e}${admMsg ? notice(esc(admMsg.text), admMsg.ok ? "success" : "destructive") : ""}
      <p class="q-label muted">Crie o acesso de alguém: a conta é criada e a pessoa recebe um e-mail para definir a própria senha. Ninguém, nem você, vê a senha.</p>
      <form id="lw-adm" class="adm"><input class="q-field" type="text" name="n" placeholder="Nome (apelido que aparece para o time)" maxlength="40" required value="${esc(admDraft.name)}">
        <input class="q-field" type="email" name="m" placeholder="E-mail" autocapitalize="none" spellcheck="false" required value="${esc(admDraft.email)}">
        <select class="q-field" name="r">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${admDraft.role === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <button class="q-btn primary block">Criar acesso e enviar e-mail</button></form>
      ${api.moveNotes && !notesMoved && !moving ? `<div class="q-card small"><div class="t">Banco das notas</div><div class="w">As notas estão no Firestore, que limita as leituras por dia. No Realtime Database não há esse limite.</div><div class="row"><button class="q-btn outline tool" id="lw-move">Mover as notas</button></div></div>` : ""}
      <div class="m">Pessoas <span class="q-badge">${members.length}</span></div><div class="list">${rows || empty("Nenhum acesso criado ainda.")}</div>`;
    const f = main.querySelector("#lw-adm");
    f.oninput = () => { admDraft = { name: f.n.value, email: f.m.value, role: f.r.value }; };
    f.onsubmit = (ev) => { ev.preventDefault(); admMsg = null; const v = { ...admDraft }; api.addMember(v.name.trim(), v.email.trim().toLowerCase(), v.role); };
    main.querySelectorAll("[data-m]").forEach((x) => x.onclick = () => api.member(x.dataset.m, x.dataset.id));
    const move = main.querySelector("#lw-move"); if (move) move.onclick = () => { move.disabled = true; api.moveNotes().finally(() => { move.disabled = false; }); };
    main.querySelectorAll("[data-role]").forEach((x) => x.onchange = () => api.member("role", x.dataset.role, x.value));
    return;
  }
  if (tab === "tasks") {
    const f = { all: () => true, free: (t) => !t.assigneeUid && t.status !== "done", mine: (t) => t.assigneeUid === me?.uid && t.status !== "done", done: (t) => t.status === "done" };
    const list = tasks.filter(f[filter]);
    const cur = here();
    main.innerHTML = `${e}<form id="lw-new"><input class="q-field" type="text" placeholder="Nova tarefa…" maxlength="200" required><button class="q-btn primary">Criar</button></form>
      ${cur.id ? `<label class="link"><input class="q-check" type="checkbox" ${linkNote ? "checked" : ""}> vincular à nota aberta: <b>${esc(cur.title || "Sem título")}</b></label>` : ""}
      <div class="q-seg" role="tablist">${[["all", "Todas"], ["free", "Livres"], ["mine", "Minhas"], ["done", "Feitas"]].map(([k, l]) => `<button role="tab" aria-selected="${filter === k}" data-f="${k}">${l}<span class="q-muted">${tasks.filter(f[k]).length}</span></button>`).join("")}</div>
      <div class="list">${list.map(card).join("") || (coming.has("tasks") ? empty("Carregando…") : filter === "all" ? empty("Nenhuma tarefa ainda.", "Crie a primeira acima.") : empty("Nenhuma tarefa nesse filtro."))}</div>`;
    main.querySelector("#lw-new").onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"); const v = i.value.trim(); if (v) { api.create(v, linkNote && cur.id ? { noteId: cur.id, notePath: cur.path || "", noteTitle: cur.title || "" } : {}); i.value = ""; } };
    main.querySelector(".link input")?.addEventListener("change", (ev) => { linkNote = ev.target.checked; });
    main.querySelectorAll("[data-f]").forEach((x) => x.onclick = () => { filter = x.dataset.f; render(); });
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
    main.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => openNote(whereIs(x.dataset.open)));
  } else if (tab === "chat") {
    main.className = "chat";
    main.innerHTML = `<div class="msgs q-scroll">${e}${[...chat].reverse().map((m) => { const mine = m.byUid === me?.uid;
      return `<div class="msg">${av(m.by, "md")}<div class="b"><div class="h"><span class="n">${mine ? "você" : "@" + esc(m.by)}</span><span class="q-caption">${hour(m.ts)}</span>${mine ? `<button class="q-btn ghost xs" data-a="rmChat" data-id="${esc(m.id)}" title="Apagar">apagar</button>` : ""}</div><div class="tx">${esc(m.text)}</div></div></div>`; }).join("") || (coming.has("chat") ? empty("Carregando…") : empty("Nenhuma mensagem ainda.", "Diga oi para o time."))}</div>
      <form id="lw-msg"><input class="q-field" type="text" placeholder="Mensagem para o time…" maxlength="2000" required autocomplete="off"><button class="q-btn primary">Enviar</button></form>`;
    main.querySelector("#lw-msg").onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"), v = i.value.trim(); if (v) { api.say(v); i.value = ""; } };
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
  } else if (tab === "comments") {
    const cur = here(), list = comments.filter((c) => sameNote(c, cur));
    main.innerHTML = `${e}${cur.id ? `<div class="link">${icon("file")}Comentários na nota: <b>${esc(cur.title || "Sem título")}</b></div>
      <form id="lw-msg"><input class="q-field" type="text" placeholder="Comentar esta nota…" maxlength="2000" required autocomplete="off"><button class="q-btn primary">Comentar</button></form>
      <div class="list">${list.map((c) => `<div class="q-card small"><div class="msg">${av(c.by, "md")}<div class="b"><div class="h"><span class="n">@${esc(c.by)}</span><span class="q-caption">${hour(c.ts)}</span></div><div class="tx">${esc(c.text)}</div></div></div>${c.byUid === me?.uid ? `<div class="row"><button class="q-btn destructive tool" data-a="rmComment" data-id="${esc(c.id)}">Excluir</button></div>` : ""}</div>`).join("") || (coming.has("comments") ? empty("Carregando…") : empty("Sem comentários nesta nota."))}</div>`
      : empty("Abra uma nota para ver e escrever comentários.")}`;
    const f = main.querySelector("#lw-msg"); if (f) f.onsubmit = (ev) => { ev.preventDefault(); const i = ev.target.querySelector("input"), v = i.value.trim(); if (v) { api.comment(v, cur); i.value = ""; } };
    main.querySelectorAll("[data-a]").forEach((x) => x.onclick = () => api[x.dataset.a](x.dataset.id));
  } else {
    const sorted = [...people].sort((a, b) => online(b) - online(a) || (a.nick || "").localeCompare(b.nick || ""));
    main.innerHTML = `${e}<div class="list">${sorted.map((p) => `<div class="q-card small"><div class="who">${av(p.nick, "lg")}<div class="grow"><div class="n"><span class="q-dot ${online(p) ? "success" : "muted"}"></span>@${esc(p.nick)}${p.uid === me?.uid ? " (você)" : ""}</div>
      <div class="w">${!online(p) ? "offline" : p.noteTitle ? `em “${esc(p.noteTitle)}”${p.noteId === spot().id && p.uid !== me?.uid ? " · <b>na mesma nota que você</b>" : ""}` : "online, sem nota aberta"}</div>${online(p) && p.snippet ? `<div class="w sn">${esc(p.snippet)}</div>` : ""}</div>
      ${online(p) && p.noteId && p.uid !== me?.uid ? `<button class="q-btn outline tool" data-open="${esc(p.noteId)}">Abrir</button>` : ""}</div></div>`).join("") || empty("Ninguém por aqui ainda.")}</div>`;
    main.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => openNote(whereIs(x.dataset.open)));
  }
}

function openNote(id) {
  window.LOWAY_OPEN_FAILED = false; window.LOWAY_OPEN = id; toggle(false);
  // the editor answers on its next look (every 160 ms)
  setTimeout(() => {
    if (!window.LOWAY_OPEN_FAILED) return;
    const text = err = "Não foi possível abrir esse documento: ele foi movido, excluído ou ainda não chegou aqui."; toggle(true);
    setTimeout(() => { if (err === text) { err = ""; render(); } }, 8000);
  }, 600);
}

function card(t) {
  const mine = t.assigneeUid === me?.uid, free = !t.assigneeUid, done = t.status === "done";
  const who = done ? `<span class="q-badge">concluída</span>` : free ? `<span class="q-badge warning">livre</span>` : `<span class="q-badge ${mine ? "success" : ""}">${mine ? "com você" : "com @" + esc(t.assigneeNick)}</span>`;
  const acts = [
    free && !done ? `<button class="q-btn primary tool" data-a="claim" data-id="${esc(t.id)}">Assumir</button>` : "",
    mine && !done ? `<button class="q-btn primary tool" data-a="finish" data-id="${esc(t.id)}">Concluir</button><button class="q-btn outline tool" data-a="release" data-id="${esc(t.id)}">Soltar</button>` : "",
    done && (mine || t.createdBy === me?.uid) ? `<button class="q-btn outline tool" data-a="reopen" data-id="${esc(t.id)}">Reabrir</button>` : "",
    t.noteId ? `<button class="q-btn outline tool" data-open="${esc(t.notePath || t.noteId)}">Abrir nota</button>` : "",
    t.createdBy === me?.uid ? `<button class="q-btn destructive tool" data-a="remove" data-id="${esc(t.id)}">Excluir</button>` : "",
  ].join("");
  return `<div class="q-card small ${done ? "done" : ""}"><div class="t">${esc(t.title)}</div>
    <div class="m">${who}${t.assigneeNick && !done ? av(t.assigneeNick, "xs") : ""}<span>criada por @${esc(t.createdByNick)}</span>${t.noteTitle ? `<span>·</span>${icon("file")}<span>${esc(t.noteTitle)}</span>` : ""}</div>
    ${acts ? `<div class="row">${acts}</div>` : ""}</div>`;
}

let api = {};
async function start() {
  render();
  if (!configured) throw new Error("Missing Firebase configuration");
  const [{ initializeApp, deleteApp }, { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged, createUserWithEmailAndPassword }, fs] = await Promise.all([
    import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`)]);
  const { collection, doc, getDoc, addDoc, setDoc, updateDoc, deleteDoc, runTransaction, writeBatch, onSnapshot, query, orderBy, serverTimestamp } = fs;
  const app = initializeApp(firebaseConfig), auth = getAuth(app);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager(), cacheSizeBytes: fs.CACHE_SIZE_UNLIMITED }) });
  auth.languageCode = "pt-BR"; // the e-mail with the link comes in Portuguese
  // the session is kept by Firebase; signing in again (or out) is seen here
  let user = await new Promise((res) => { const off = onAuthStateChanged(auth, (u) => { off(); res(u); }); });
  if (!user) user = await loginDialog({ signIn: async (mail, pass) => (await signInWithEmailAndPassword(auth, mail, pass)).user, reset: (mail) => sendPasswordResetEmail(auth, mail) });
  const mail = (user.email || "").toLowerCase();
  const signOutNow = async () => { await signOut(auth); location.reload(); };
  // the rules only take a confirmed e-mail; one confirmed since the last token needs a new token to say so
  let confirmed = true;
  try {
    const says = async () => (await user.getIdTokenResult()).claims.email_verified === true;
    if (!(confirmed = await says())) { await user.reload(); await user.getIdToken(true); confirmed = await says(); }
  } catch (e) { console.warn("waydocs: e-mail confirmado?", e); confirmed = true; } // offline: the rules decide
  if (!confirmed) { status = "off"; blockedDialog(mail, signOutNow, null, () => sendPasswordResetEmail(auth, mail)); return; }
  // who may come in (and who administers) is the `members` collection; the rules check the same document
  let mine = null, unsure = null;
  try { const s = await getDoc(doc(db, "members", mail)); mine = s.exists() ? s.data() : null; } catch (e) { unsure = e; console.warn("waydocs: members", e); }
  // where the notes are (loway-notes.js); its copy of the members answers when Firestore's day is over
  const N = await import("./loway-notes.js?v=__BUILD__"), ask = N.rest({ url: firebaseConfig.databaseURL, token: () => user.getIdToken() });
  const inNotes = !!firebaseConfig.databaseURL && (await N.home({ ask })) === "notes";
  if (unsure && inNotes) mine = await ask(`members/${N.keyOf(mail)}`).catch(() => null);
  if (!(mine && mine.active === true)) { status = "off"; blockedDialog(mail, signOutNow, unsure?.code === "permission-denied" ? null : unsure); return; }
  const admin = mine.role === "admin";
  const nick = (mine.name || user.displayName || mail.split("@")[0]).trim();
  me = { uid: user.uid, nick, mail, admin, canWrite: admin || mine.role === "editor" };
  const leave = async () => { if (confirm("Sair da conta @" + nick + "?")) await signOutNow(); };
  panel.querySelector(".out").onclick = leave;
  // the interface language is the account's (prefs/{uid}), so it follows the person to any browser. The
  // editor takes it from LOWAY_LANG and says which one it draws on LOWAY_LANG_NOW (src/app/loway.rs);
  // the copy in localStorage is what it opens in before the account answers.
  const myPrefs = doc(db, "prefs", me.uid), LANG_KEY = "waydocs.lang2";
  // v:2 marks a language that was chosen: older documents only recorded the page's default (Chinese/English)
  const keepLang = (lang) => {
    localStorage.setItem(LANG_KEY, lang);
    setDoc(myPrefs, { lang, v: 2, ts: serverTimestamp() }).catch((e) => console.warn("waydocs: idioma", e));
  };
  getDoc(myPrefs).then((s) => { const d = s.data(); return d?.v >= 2 ? d.lang : undefined; },(e) => console.warn("waydocs: idioma", e)).then((account) => {
    if (account) { localStorage.setItem(LANG_KEY, account); window.LOWAY_LANG = account; }
    let seen;
    setInterval(() => {
      const now = window.LOWAY_LANG_NOW;
      if (!now || now === seen) return;
      // the first look is not a choice, unless one made here never reached the account
      if (seen !== undefined || (!account && localStorage.getItem(LANG_KEY))) keepLang(now);
      seen = now;
    }, 400);
  });
  // signed out in another tab
  onAuthStateChanged(auth, (u) => { if (!u) location.reload(); });  const fail = (e) => { status = "fail"; coming.clear(); err = e?.code === "permission-denied" ? "Sem permissão: publique as regras do Firestore (loway/firebase/firestore.rules)." : e?.code === "auth/operation-not-allowed" ? "Ative o login por e-mail/senha no Firebase (Authentication)." : e?.message || String(e); render(); };
  const guard = (f) => async (...a) => { err = ""; try { if (!me.canWrite) throw new Error("Seu perfil é somente leitura."); await f(...a); } catch (e) { const was = status; fail(e); status = was; updatePresence(); } }; // (an action refused is not the connection gone)

  lists.tasks = () => { coming.add("tasks"); onSnapshot(query(collection(db, "tasks"), orderBy("createdAt", "desc")), (s) => { coming.delete("tasks"); tasks = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, fail); };
  // An abruptly closed tab stops sending heartbeats without a final snapshot.
  setInterval(updatePresence, 5000);

  // chat and comments fail on their own (e.g. rules not published yet) without taking the rest of the panel down
  const soft = (what) => (e) => { console.warn("waydocs:", what, e); coming.clear(); if (e?.code === "permission-denied") { err = `Sem permissão em ${what}: publique a versão mais recente de loway/firebase/firestore.rules no Firebase.`; render(); } };
  lists.chat = () => { coming.add("chat"); onSnapshot(query(collection(db, "chat"), orderBy("ts", "desc"), fs.limit(150)), (s) => { coming.delete("chat"); chat = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })); render(); }, soft("chat")); };
  lists.comments = () => { coming.add("comments"); onSnapshot(query(collection(db, "comments"), orderBy("ts", "desc")), (s) => { coming.delete("comments"); comments = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })); render(); }, soft("comentários")); };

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
    comment: guard((text, n) => addDoc(collection(db, "comments"), { text, noteId: n.id, notePath: n.path || "", noteTitle: n.title || "", by: nick, byUid: me.uid, ts: serverTimestamp() })),
    rmComment: guard((id) => deleteDoc(doc(db, "comments", id))),
  };

  // spreadsheets: the editor is a separate module, loaded the first time someone opens it
  let sheets = null;
  const openSheets = async (create) => {
    try {
      const module = await import("./loway-sheets.js?v=__BUILD__");
      sheets ??= module.init({ db, fs, me, nick, icon });
      await sheets.open(create);
    } catch (e) { fail(e); }
  };
  window.LOWAY_OPEN_SHEETS = () => openSheets(false);
  if (me.canWrite) window.LOWAY_CREATE_SHEET = () => openSheets(true);

  // the AI panel (loway-ai.js); its button in the editor's header shows once it is here
  import("./loway-ai.js?v=__BUILD__").then(({ mount }) => {
    mount({ token: () => user.getIdToken(), who: me.uid, canWrite: me.canWrite, icon, opened: () => toggle(false), where: (path) => whereIs(path) });
    window.LOWAY_ONLINE_CHANGED = true;
  }).catch((e) => console.warn("waydocs: IA", e));

  // administration (admins only; the rules refuse anyone else): the people allowed in are documents of `members`
  if (admin) {
    lists.admin = () => onSnapshot(collection(db, "members"), { includeMetadataChanges: true }, (s) => {
      members = s.docs.map((d) => ({ ...d.data(), email: d.id })); render();
      if (inNotes && !s.metadata.fromCache && !s.metadata.hasPendingWrites) N.agree({ ask, me, people: members }).catch((e) => console.warn("waydocs: acessos das notas", e));
    }, fail);
    const say = (ok, text) => { admMsg = { ok, text }; render(); };
    const adm = (f) => async (...a) => { try { await f(...a); } catch (e) { say(false, e?.code === "permission-denied" ? "Sem permissão: publique as regras mais recentes (loway/firebase/firestore.rules)." : e?.code === "auth/network-request-failed" ? "Sem conexão com a internet." : e?.code === "auth/invalid-email" ? "E-mail inválido." : e?.code === "auth/too-many-requests" ? "Muitos envios seguidos. Espere alguns minutos." : e?.message || String(e)); } };
    const pass = () => { const u = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...u)); }; // never shown nor kept: the person sets their own
    const sendLink = (email) => sendPasswordResetEmail(auth, email);
    // the notes' database has a copy of who may come in: who is taken off there loses the notes at once
    const copyOf = async (email, m) => { if (inNotes) await N.mirror(ask, email, m); }, now = (email) => members.find((x) => x.email === email) ?? {};
    api.moveNotes = adm(async () => {
      if (!confirm("Mover as notas para o Realtime Database?\n\nLeva alguns instantes. O app do time recarrega sozinho no fim, e as notas antigas continuam guardadas no Firestore.")) return;
      moving = true; const files = collection(db, "files"), list = (s) => s.docs.map((d) => [d.id, d.data()]);
      try {
        const { files: n, left } = await N.migrate({ ask, me, people: (await fs.getDocs(collection(db, "members"))).docs.map((d) => ({ ...d.data(), email: d.id })), say: (text) => say(true, text),
          changes: async (ms) => list(await fs.getDocsFromServer(ms ? query(files, fs.where("ts", ">", fs.Timestamp.fromMillis(ms))) : files)) });
        say(true, `Pronto: ${n} arquivos movidos e conferidos.${left.length ? ` ${left.length} não puderam ser copiados e continuam só no Firestore: ${left.slice(0, 5).join(", ")}.` : ""} Recarregando…`); setTimeout(() => location.reload(), left.length ? 12000 : 2500);
      } catch (e) { moving = false; if (e?.code === "permission-denied") throw new Error(e.at ? `O Realtime Database recusou (${e.at}). Confira se as regras publicadas são as de loway/firebase/database.rules.json.` : "O Firestore recusou a leitura. Confira as regras dele (loway/firebase/firestore.rules)."); throw e; }
    });
    api.addMember = adm(async (name, email, role) => {
      say(true, "Criando o acesso…");
      if (members.some((m) => m.email === email)) throw new Error("Esse e-mail já está na lista.");
      await setDoc(doc(db, "members", email), { name, email, role: role === "viewer" ? "viewer" : "editor", active: true, createdBy: nick, createdAt: serverTimestamp() });
      await copyOf(email, { name, role: role === "viewer" ? "viewer" : "editor", active: true });
      // the login itself is made in a second Firebase app, so this admin session stays as it is
      const sec = initializeApp(firebaseConfig, "criar-" + Date.now()), sa = getAuth(sec);
      try { await createUserWithEmailAndPassword(sa, email, pass()); }
      catch (e) { if (e?.code !== "auth/email-already-in-use") { await deleteDoc(doc(db, "members", email)).catch(() => {}); await copyOf(email, null).catch(() => {}); throw e; } }
      finally { try { await signOut(sa); } catch {} try { await deleteApp(sec); } catch {} }
      await sendLink(email);
      admDraft = { name: "", email: "", role: "editor" };
      say(true, `Acesso criado. Enviamos para ${email} um e-mail com o link para criar a senha.`);
    });
    api.member = adm(async (what, email, value) => {
      const r = doc(db, "members", email);
      if (what === "toggle") { const m = members.find((x) => x.email === email); await updateDoc(r, { active: !m?.active }); await copyOf(email, { ...m, active: !m?.active }); say(true, m?.active ? `${email} foi desativado: não entra mais.` : `${email} foi ativado.`); }
      else if (what === "role") { await updateDoc(r, { role: value === "viewer" ? "viewer" : "editor" }); await copyOf(email, { ...now(email), role: value === "viewer" ? "viewer" : "editor" }); say(true, "Perfil atualizado."); }
      else if (what === "resend") { await sendLink(email); say(true, `E-mail com o link de senha enviado para ${email}.`); }
      else if (what === "drop") { if (!confirm(`Remover ${email}? A pessoa perde o acesso na hora.`)) return; await deleteDoc(r); await copyOf(email, null); say(true, `${email} removido. Para apagar também o login no Firebase, use loway/firebase/members.mjs purge.`); }
    });
  }

  // notes and folders: the library's files, shared through Firestore (collection "files")
  const S = window.LOWAY_SYNC;
  S.canWrite = !!me.canWrite; // the editor offers renaming and deleting project folders only then (src/app/loway.rs)
  const MAX = 700_000; // Firestore's 1 MiB per document, base64 included
  const idOf = async (p) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(p)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  // pictures go to Firestore as AVIF (loway-images.js, a worker: longest side 1600 px, then 1100, 800, until it
  // fits) under their own path; this page keeps what it had. Where the worker can't run, WebP as before (JPEG
  // where the browser writes no WebP: Safari's canvas hands back a PNG, too big for Firestore).
  // An AVIF that comes in is turned back into WebP / PNG before the editor reads it (its decoder has no AVIF).
  const isPic = (p) => /\.(png|jpe?g|webp|bmp)$/i.test(p);
  const isAvif = (u) => u && u.length > 12 && String.fromCharCode(...u.subarray(4, 12)) === "ftypavif";
  let worker = null, broken = false, seq = 0;
  const jobs = new Map();
  const work = (op, bytes) => new Promise((res, rej) => {
    if (broken || typeof Worker === "undefined") return rej(new Error("sem worker de imagens"));
    if (!worker) {
      worker = new Worker(new URL("./loway-images.js?v=__BUILD__", import.meta.url), { type: "module" });
      worker.onmessage = ({ data: { id, bytes, error } }) => { const j = jobs.get(id); jobs.delete(id); if (j) error ? j.rej(new Error(error)) : j.res(bytes); };
      // a browser without module workers (or the files missing): every job fails and the fallbacks take over
      worker.onerror = (e) => { e.preventDefault?.(); broken = true; for (const j of jobs.values()) j.rej(new Error("worker de imagens indisponível")); jobs.clear(); };
    }
    // a worker stuck or killed (a phone short of memory) must not hold the notes' sync: past a minute it starts over
    const id = ++seq, stop = setTimeout(() => {
      if (!jobs.has(id)) return;
      worker.terminate(); worker = null;
      for (const j of jobs.values()) j.rej(new Error("o worker de imagens não respondeu")); jobs.clear();
    }, 60_000);
    jobs.set(id, { res: (v) => { clearTimeout(stop); res(v); }, rej: (e) => { clearTimeout(stop); rej(e); } });
    const copy = bytes.slice();
    worker.postMessage({ id, op, bytes: copy, max: MAX }, [copy.buffer]);
  });
  async function webp(bytes) {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return bytes;
    try {
      const img = await createImageBitmap(new Blob([bytes]));
      for (const [side, q] of [[1600, 0.82], [1100, 0.7], [800, 0.6]]) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        let blob = await c.convertToBlob({ type: "image/webp", quality: q });
        if (blob.type !== "image/webp") blob = await c.convertToBlob({ type: "image/jpeg", quality: q });
        const out = new Uint8Array(await blob.arrayBuffer());
        if (out.length <= MAX || side === 800) { img.close?.(); return out.length < bytes.length || bytes.length > MAX ? out : bytes; }
      }
    } catch (e) { console.warn("waydocs: não deu para comprimir a imagem", e); }
    return bytes;
  }
  async function shrink(bytes) {
    // an AVIF bigger than the picture itself (a tiny icon) is not worth it: the picture goes as it is
    try { const out = await work("avif", bytes); return out.length < bytes.length || bytes.length > MAX ? out : bytes; }
    catch (e) { console.warn("waydocs: AVIF indisponível, usando WebP", e); }
    return webp(bytes);
  }
  // one picture after another, so a later change of the same file never lands before an earlier one
  const opening = new Map();
  const arrive = (f) => {
    const wait = opening.get(f.path);
    if (!wait && !isAvif(f.bytes)) { S.inbox.push(f); return; }
    const p = (wait || Promise.resolve()).then(async () => {
      if (isAvif(f.bytes) && !/\.avif$/i.test(f.path)) {
        try { f.bytes = await work("open", f.bytes); } catch (e) { console.warn("waydocs: não deu para abrir a imagem AVIF", f.path, e); }
      }
      S.inbox.push(f);
    });
    opening.set(f.path, p);
    p.finally(() => { if (opening.get(f.path) === p) opening.delete(f.path); });
  };
  const setSyncing = (v) => {
    if (syncing === v) return;
    syncing = v;
    updatePresence();
  };
  // what could not be sent yet, said on the page until it has gone: the text is only in this browser meanwhile
  const bar = document.body.appendChild(Object.assign(document.createElement("div"), { className: "q-ui lw-stuck", hidden: true }));
  bar.setAttribute("role", "alert");
  function stuck({ files: list, error }) {
    bar.hidden = !list.length && !error; unsaved = !bar.hidden; updatePresence();
    if (bar.hidden) return;
    const big = list.filter((f) => f.bytes?.length > MAX).map((f) => f.path.split("/").pop());
    const why = big.length ? `Grande demais para salvar (limite de 700 KB): ${big.join(", ")}` : error?.code === "permission-denied" ? "O servidor recusou a gravação (sem permissão)." : error?.code === "resource-exhausted" ? "O limite diário do banco acabou." : navigator.onLine === false ? "Sem conexão com a internet." : "Não foi possível salvar no servidor.";
    bar.innerHTML = `<div class="q-toast" style="display:flex;align-items:center;gap:8px;width:max-content"><span class="q-dot destructive" style="flex:none"></span><span>${esc(why)} O texto está só neste navegador${big.length ? "." : "; tentando de novo."}</span><button class="q-btn outline tool try" style="flex:none"${big.length ? " hidden" : ""}>Tentar agora</button><button class="q-btn outline tool copy" style="flex:none"${list.length ? "" : " hidden"}>Baixar cópia</button></div>`;
    bar.querySelector(".try").onclick = () => files.idle();
    bar.querySelector(".copy").onclick = () => list.forEach((f) => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([f.bytes])), download: f.path.split("/").pop() }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); });
  }
  // what is written here and by the others, joined (loway-sync.js)
  notesMoved = inNotes || !firebaseConfig.databaseURL;
  const kept = new Map(), notes = inNotes ? N.store({ ask, fs, db, docs: kept }) : null;
  let beside = 0; // when someone else was last on this note (a rename takes them off it for a moment)
  const files = filesSync({
    // In the notes' database only the letters go, almost at once. In Firestore each time is a write, and a read for everyone
    // here: alone in a note, what is typed goes out every few seconds.
    wait: (typing) => inNotes ? (Date.now() - beside > 30_000 ? 250 : 15) : typing && Date.now() - beside > 30_000 ? 5000 : 120,
    db, fs: notes ?? fs, uid: me.uid, nick, idOf, max: MAX, onSyncing: setSyncing, onStuck: stuck, store: localStorage, online: () => navigator.onLine !== false,
    inbox: () => S.inbox, give: arrive,
    prepare: (path, bytes) => (isPic(path) && !isAvif(bytes) ? shrink(bytes) : bytes),
    valid: (path, text) => { if (/\.excalidraw$/i.test(path)) { try { JSON.parse(text); return true; } catch { return false; } } return !/\.xml$/i.test(path) || !new DOMParser().parseFromString(`<r>${text.replace(/^\s*<\?xml[^>]*\?>/, "")}</r>`, "text/xml").querySelector("parsererror"); },
  });
  whereIs = files.where;
  addEventListener("online", () => files.idle());
  // a read-only profile can still type in the editor: said on the page, since none of it is kept
  let hush; const readOnly = () => { bar.hidden = false; bar.innerHTML = `<div class="q-toast" style="display:flex;align-items:center;gap:8px;width:max-content"><span class="q-dot destructive" style="flex:none"></span><span>Seu perfil é somente leitura: o que você escreve aqui não é salvo.</span></div>`; clearTimeout(hush); hush = setTimeout(() => { bar.hidden = true; }, 8000); };
  S.push = me.canWrite ? guard((list) => files.push(list)) : readOnly;
  const { follow } = await import("./loway-files.js?v=__BUILD__");
  const opened = () => { S.ready = true; if (status === "off") { status = "on"; updatePresence(); } };
  const rt = firebaseConfig.databaseURL ? await import(`${CDN}/firebase-database.js`).catch((e) => { console.warn("waydocs: Realtime Database", e); return null; }) : null, base = rt?.getDatabase(app, firebaseConfig.databaseURL);
  if (!inNotes) {
    follow({ fs, db, fail, ready: opened, take: (changes) => files.snapshot(changes) }).catch(fail);
    // moved while this page is open: at a pause in the typing (8 s at most: the move looks here for 15 more) what is
    // typed is sent, and the page starts again over there. The page that is moving them has its own end.
    let key = 0, going = false; addEventListener("keydown", () => { key = Date.now(); }, true);
    if (rt) rt.onValue(rt.ref(base, "state/notes"), async (s) => {
      if (!s.val() || moving || going) return; going = true;
      const by = Date.now() + 8000; while (Date.now() < by && Date.now() - key < 1500) await new Promise((r) => setTimeout(r, 200));
      try { window.LOWAY_FLUSH?.(); } catch (e) { console.warn("waydocs: salvar ao sair", e); }
      await Promise.race([files.idle(), new Promise((r) => setTimeout(r, 3000))]); location.reload();
    }, () => {});
  } else {
    // the notes from one database and the pictures from the other: the library opens with both
    const first = { notes: [], pictures: [] }, here = new Set();
    const take = (which) => (list) => here.size === 2 ? files.snapshot(list) : first[which].push(...list);
    const ready = (which) => () => { if (here.has(which)) return; here.add(which); if (here.size === 2) { files.snapshot([...first.notes, ...first.pictures]); opened(); } };
    if (!rt) return fail(new Error("Sem conexão com o banco das notas. Recarregue a página."));
    N.follow({ rt, base, docs: kept, box: await N.cabinet("waydocs.notes." + me.uid), take: take("notes"), ready: ready("notes"), fail }).catch(fail);
    // without them (Firestore's day is over) the notes open all the same
    const without = (e) => { console.warn("waydocs: imagens", e); ready("pictures")(); };
    follow({ fs, db, fail: without, ready: ready("pictures"), take: (list) => take("pictures")(list.filter((c) => N.heavy(c.doc.data()?.path ?? ""))) }).catch(without); setTimeout(() => ready("pictures")(), 12_000);
  }
  // the page going away (F5, the tab closed, the phone locked): what is typed is saved and sent, and what
  // Firestore had no time to take waits in this browser for the next visit
  const flush = () => { if (S.ready) try { window.LOWAY_FLUSH?.(); } catch (e) { console.warn("waydocs: salvar ao sair", e); } };
  addEventListener("pagehide", () => { flush(); if (S.ready && me.canWrite) files.leave(); });
  addEventListener("pageshow", (e) => e.persisted && files.stay());
  document.addEventListener("visibilitychange", () => { if (document.hidden) { flush(); files.idle(); } });
  // and the note that was open in this tab opens again (src/app/loway.rs clears the wish once it did)
  const HERE = "waydocs.here", was = sessionStorage.getItem(HERE);
  if (was) { window.LOWAY_REOPEN = was; setTimeout(() => { window.LOWAY_REOPEN = null; }, 20_000); }
  setInterval(() => { if (window.LOWAY_REOPEN) window.LOWAY_REOPEN = files.where(window.LOWAY_REOPEN); const n = window.LOWAY_NOW; if (n && S.ready && !window.LOWAY_REOPEN && (n.path || "") !== (sessionStorage.getItem(HERE) || "")) sessionStorage.setItem(HERE, n.path || ""); }, 500);

  // presence: what I have open, by nickname; a heartbeat keeps "online" true
  // the caret's place (block and offset) goes too, so the others can show my name on my line
  let last = "", lastAt = 0, lastNote;
  const keyOf = (n) => `${n.id}|${n.title}|${n.block}|${n.off}|${n.snippet}`;
  const beat = (force) => {
    const n = spot(), key = keyOf(n);
    if (!force && key === last && document.hidden) return;
    last = key; lastAt = Date.now();
    const noteId = n.id || "";
    const data = { nick, noteId, noteTitle: n.title || "", block: n.block ?? null, off: n.off ?? 0, snippet: n.snippet || "", ts: serverTimestamp() };
    if (noteId !== lastNote) data.pointer = null; // left by a version that sent the mouse this way
    lastNote = noteId;
    return setDoc(doc(db, "presence", me.uid), data, { merge: true }).catch(fail);
  };
  // Who is around, carets and mouse pointers go through the live channel (loway-live.js, Realtime Database) when it
  // answers, sent as they change (~20 a second). Otherwise through the Firestore presence, where each write is a read of
  // the day's 50 thousand for everyone with the app open: a new note at once, the caret every 5 s, no mouse pointers.
  let liveCh = null, liveNote, stopPresence = null, known = [], lastHere = 0;
  const others = () => liveCh ? liveCh.peers() : people;
  const everyone = (list) => { people = list; updatePresence(); if (tab === "people") render(); };
  const presence = () => {
    beat(true);
    stopPresence ??= onSnapshot(collection(db, "presence"), (s) => everyone(s.docs.map((d) => ({ ...d.data({ serverTimestamps: "estimate" }), uid: d.id }))), fail);
  };
  setInterval(() => { if (stopPresence) beat(false); }, 60000);
  setInterval(() => {
    const n = spot(), moved = (n.id || "") !== lastNote;
    if (liveCh) {
      if (!moved && Date.now() - lastHere < 1000) return;
      lastHere = Date.now(); lastNote = n.id || ""; liveCh.here(n.id || "", n.title || "", n.snippet || "");
    } else if (stopPresence && keyOf(n) !== last && (moved || Date.now() - lastAt > 5000)) beat(true);
  }, 180);
  // who else is on this same note, and where (read by the editor, which answers with screen positions)
  const peers = () => {
    const cur = spot(), list = [], info = {};
    if (liveCh) {
      if ((cur.id || "") !== liveNote) { liveNote = cur.id || ""; liveCh.join(liveNote); }
      liveCh.caret(cur.id && cur.block != null ? cur.block : null, cur.off || 0);
    }
    for (const p of others()) {
      if (p.uid === me.uid || !online(p) || !cur.id || p.noteId !== cur.id) continue;
      if (Date.now() - beside > 30_000) files.idle(); // just arrived: what was waiting goes now
      beside = Date.now(); if (p.block == null) continue;
      list.push({ uid: p.uid, block: p.block, off: p.off || 0 }); info[p.uid] = { nick: p.nick, tint: tint(p.nick) };
    }
    window.LOWAY_PEERS_INFO = info; window.LOWAY_PEERS = list;
  };
  setInterval(peers, 40);
  // the live channel connects meanwhile (up to a few seconds)
  (async () => {
    let ch = null;
    try {
      const { live } = await import("./loway-live.js?v=__BUILD__");
      ch = await live({ app, cdn: CDN, uid: me.uid, nick, databaseURL: firebaseConfig.databaseURL, token: () => user.getIdToken(), hold: true });
    } catch (e) { console.warn("waydocs: canal ao vivo indisponível, usando o Firestore", e); }
    if (!ch) return presence();
    liveCh = ch; lastNote = undefined;
    ch.onChange(peers);
    const gather = () => {
      if (!liveCh) return;
      const n = spot(), on = [{ uid: me.uid, nick, noteId: n.id || "", noteTitle: n.title || "", snippet: n.snippet || "", ts: { toMillis: () => Date.now() } }, ...ch.people()], here = new Set(on.map((p) => p.uid));
      everyone([...on, ...known.filter((p) => !here.has(p.uid))]);
    };
    ch.onPeople(gather);
    // refused from now on: this page reads and writes the Firestore presence again, at its pace
    ch.onDown(() => { liveCh = null; everyone([]); presence(); peers(); });
    // Pessoas lists who is away too: their names are read once
    const s = await fs.getDocs(collection(db, "presence")).catch(() => null);
    known = s?.docs.map((d) => ({ uid: d.id, nick: d.data().nick || "" })) ?? [];
    if (!known.some((p) => p.uid === me.uid && p.nick === nick)) beat(true);
    gather();
    const { pointers } = await import("./loway-pointers.js?v=__BUILD__");
    pointers(caretLayer, me.uid, spot, () => liveCh ? others() : [], (points) => !liveCh || liveCh.pointer(points), tint, { every: 50, frame: 33 });
  })().catch((e) => console.warn("Waydocs live presence", e));
  document.addEventListener("visibilitychange", () => !document.hidden && stopPresence && beat(true));
  render();
}
start().catch((e) => { window.waydocsFailure("Não foi possível conectar ao Waydocs. Confira a conexão.", e); status = "fail"; err = e?.code === "auth/operation-not-allowed" ? "Ative o login por e-mail/senha no Firebase (Authentication)." : e?.message || String(e); render(); });
setInterval(() => { const a = document.activeElement; if (panel.classList.contains("open") && !(main.contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) render(); }, 30000);
