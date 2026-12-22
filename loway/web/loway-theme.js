// Aparência do Waydocs: Sistema, Claro ou Escuro. Uma escolha só, guardada no navegador, para a página
// inicial, o login e o editor (src/app/loway.rs a lê e grava: é a mesma de Configurações › Aparência).
(() => {
  const KEY = "waydocs.theme", system = matchMedia("(prefers-color-scheme: dark)"), root = document.documentElement;
  let choice = "";
  const read = () => { try { const v = localStorage.getItem(KEY); choice = v === "light" || v === "dark" ? v : ""; } catch {} };
  function apply() {
    const dark = choice ? choice === "dark" : system.matches;
    root.dataset.quiet = dark ? "dark" : "light";
    if (window.LOWAY_DARK !== undefined) window.LOWAY_DARK = dark;
    mark();
    dispatchEvent(new Event("quiet-look"));
  }
  const svg = (d) => `<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  // ícones desenhados para o projeto
  const OPTIONS = [
    ["", "Sistema", '<rect x="2" y="3" width="14" height="9.5" rx="2"/><path d="M6 15.5h6M9 12.5v3"/>'],
    ["light", "Claro", '<circle cx="9" cy="9" r="3"/><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M14.3 3.7l-1.4 1.4M5.1 12.9l-1.4 1.4"/>'],
    ["dark", "Escuro", '<path d="M15 10.6A6.3 6.3 0 0 1 7.4 3a6.3 6.3 0 1 0 7.6 7.6z"/>'],
  ];
  // o botão mostra o ícone da escolha; as opções marcam qual é
  function mark() {
    const [, name, d] = OPTIONS.find(([v]) => v === choice);
    document.querySelectorAll(".wd-theme").forEach((box) => {
      const b = box.firstElementChild;
      b.innerHTML = svg(d);
      b.title = `Aparência: ${name}`;
      b.setAttribute("aria-label", b.title);
      box.querySelectorAll("[value]").forEach((o) => o.setAttribute("aria-pressed", String(o.value === choice)));
    });
  }
  const open = (box, on) => {
    box.lastElementChild.hidden = !on;
    box.firstElementChild.setAttribute("aria-expanded", String(on));
  };
  // um botão discreto que abre as três opções, onde a página o quiser pôr (depois, chame mark)
  function toggle() {
    const box = document.createElement("div");
    box.className = "wd-theme";
    box.innerHTML = `<button type="button" aria-expanded="false"></button><div role="group" aria-label="Aparência" hidden>${OPTIONS.map(([v, name, d]) => `<button type="button" value="${v}">${svg(d)}<span>${name}</span></button>`).join("")}</div>`;
    box.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b === box.firstElementChild) return open(box, box.lastElementChild.hidden);
      choice = b.value;
      try { localStorage.setItem(KEY, choice); } catch {}
      open(box, false);
      box.firstElementChild.focus();
      apply();
    };
    box.onkeydown = (e) => { if (e.key === "Escape" && !box.lastElementChild.hidden) { open(box, false); box.firstElementChild.focus(); } };
    box.addEventListener("focusout", (e) => { if (e.relatedTarget && !box.contains(e.relatedTarget)) open(box, false); });
    return box;
  }
  // a barra do navegador segue o que está desenhado (aqui ou pelo editor, loway.js); app.html tem uma
  // meta para cada esquema do aparelho, e a escolha vale para as duas
  addEventListener("quiet-look", () => {
    const color = root.dataset.quiet === "dark" ? "#000000" : "#ffffff";
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", color));
  });
  document.addEventListener("pointerdown", (e) => document.querySelectorAll(".wd-theme").forEach((box) => { if (!box.contains(e.target)) open(box, false); }), true);
  read();
  apply();
  // com o editor aberto e "sistema" escolhido, quem acompanha o sistema é ele
  system.addEventListener?.("change", () => { if (window.LOWAY_DARK === undefined) apply(); });
  addEventListener("storage", (e) => { if (e.key === KEY) { read(); apply(); } });
  window.wdTheme = { toggle, mark };
})();
