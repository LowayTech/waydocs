#!/usr/bin/env bash
# Build completo do Waydocs web (wasm + painel do time) em UMA pasta pronta para o Cloudflare Pages.
#
#   scripts/build-web.sh [pasta-de-saida]        (padrao: dist-web)
#
# O que faz, em ordem:
#   1. Prepara o ambiente: Rust (versao de rust-toolchain.toml), alvo wasm32, zsh, wasm-bindgen NA VERSAO do
#      Cargo.lock e wasm-opt (binaryen). Instala o que faltar (Linux; no macOS use brew).
#   2. Roda web/build.sh (perfil `web` + wasm-opt): quiet_md.js, o .wasm otimizado, katex/mermaid, l10n-*.bin,
#      assets-late.bin, guides.bin, fontes e index.html.
#   3. Empacota o frontend do Waydocs a partir de loway/web/.
#      A versao do service worker vira a do commit, entao cada deploy troca o cache dos usuarios.
#   4. Gera libraries/loway.qmdb (o pacote de biblioteca que o app.html carrega). Origem: a pasta
#      web/library/ se existir (empacotada por web/bundle.py); senao, uma biblioteca vazia (as notas vivem no Firestore).
#   5. Escreve o _headers do Cloudflare e VERIFICA a saida (arquivos obrigatorios, nenhum arquivo acima de
#      25 MiB, configuracao do Firebase preenchida, nenhuma chave/regra publicada por engano).
#
# Variaveis: FAST=1 (build rapido, sem wasm-opt: so para teste local, NAO cabe no Cloudflare),
#            ALLOW_NO_WASM_OPT=1 (continua sem wasm-opt), WASM_BINDGEN=<caminho>.
# No Cloudflare Pages: Build command  `bash scripts/build-web.sh dist-web`   Output directory `dist-web`.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); repo=$(dirname "$here")
out=${1:-$repo/dist-web}; mkdir -p "$out"; out=$(cd "$out" && pwd)
cd "$repo"
log() { printf '\n==> %s\n' "$*"; }
die() { printf 'ERRO: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
SUDO=""; if [ "$(id -u)" != 0 ] && have sudo; then SUDO="sudo"; fi
apt_install() { have apt-get || return 1; $SUDO apt-get update -qq >/dev/null 2>&1 || true; $SUDO apt-get install -y -qq "$@" >/dev/null; }

# ---- 1. ambiente ----------------------------------------------------------------------------------
log "1/5 Ambiente"
if ! have rustup; then
  have curl || die "precisa de curl para instalar o Rust"
  curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
fi
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
have cargo || die "cargo nao encontrado depois de instalar o Rust"
# dentro do repo, rust-toolchain.toml escolhe a versao; isto baixa essa versao e o alvo wasm
rustup toolchain install --profile minimal >/dev/null 2>&1 || rustup show >/dev/null
rustup target add wasm32-unknown-unknown
echo "rust: $(rustc --version)"

have zsh || apt_install zsh || die "web/build.sh precisa do zsh (apt-get install zsh / brew install zsh)"

ver=$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/version = |"/, ""); print; exit }' Cargo.lock)
[ -n "$ver" ] || die "nao achei a versao do wasm-bindgen no Cargo.lock"
wbdir="$HOME/.local/wasm-bindgen-$ver"
if [ -z "${WASM_BINDGEN:-}" ]; then
  WASM_BINDGEN="$wbdir/bin/wasm-bindgen"
  if [ ! -x "$WASM_BINDGEN" ]; then
    mkdir -p "$wbdir/bin"
    got=""
    # binario pronto (rapido) para Linux x86_64; se nao existir, compila (alguns minutos)
    if [ "$(uname -s)-$(uname -m)" = "Linux-x86_64" ] && have curl; then
      url="https://github.com/rustwasm/wasm-bindgen/releases/download/$ver/wasm-bindgen-$ver-x86_64-unknown-linux-musl.tar.gz"
      if curl -fsSL "$url" | tar -xz -C "$wbdir/bin" --strip-components=1 --wildcards '*/wasm-bindgen' 2>/dev/null; then got=1; fi
    fi
    [ -x "$WASM_BINDGEN" ] || cargo install wasm-bindgen-cli --version "$ver" --locked --root "$wbdir"
  fi
fi
export WASM_BINDGEN
"$WASM_BINDGEN" --version | grep -q "$ver" || die "wasm-bindgen diferente de $ver (o do Cargo.lock): $("$WASM_BINDGEN" --version)"
echo "wasm-bindgen: $ver"

if [ -z "${FAST:-}" ] && ! have wasm-opt; then
  apt_install binaryen || { have brew && brew install binaryen; } || true
fi
if [ -z "${FAST:-}" ] && ! have wasm-opt; then
  [ -n "${ALLOW_NO_WASM_OPT:-}" ] || die "wasm-opt (binaryen) nao encontrado: sem ele o .wasm passa de 25 MiB e o Cloudflare recusa. Instale (apt-get install binaryen / brew install binaryen) ou use ALLOW_NO_WASM_OPT=1 so para teste."
fi
have wasm-opt && echo "wasm-opt: $(wasm-opt --version)"

# ---- 2. app wasm ----------------------------------------------------------------------------------
log "2/5 Build do app (web/build.sh)"
zsh "$repo/web/build.sh" "$out"

# ---- 3. frontend do Waydocs ----------------------------------------------------------------------
log "3/5 Frontend do Waydocs"
frontend="$repo/loway/web"
for f in loway.js loway-config.js loway-sync.js loway-notes.js loway-pointers.js loway-live.js loway-sheets.js loway-images.js quiet-ui.css doc-stack.js loway-theme.js loway-sw.js manifest.webmanifest icon-192.png icon-512.png apple-touch-icon.png favicon-32.png favicon.svg index.html app.html; do
  [ -f "$frontend/$f" ] || die "$frontend/$f nao existe"
  cp "$frontend/$f" "$out/$f"
done
# o Cloudflare a mostra, com status 404, em qualquer endereco que nao existe (sem ela, mostraria a pagina inicial)
cp "$frontend/404.html" "$out/404.html"
cp "$frontend/loway-files.js" "$out/loway-files.js"
# o codificador AVIF das imagens (loway-images.js), vendorizado de @jsquash/avif: so a versao de uma thread
mkdir -p "$out/avif"
for f in avif_enc.js avif_enc.wasm LICENSE; do
  [ -f "$frontend/avif/$f" ] || die "$frontend/avif/$f nao existe"
  cp "$frontend/avif/$f" "$out/avif/$f"
done
# a IA: o painel e a funcao do Cloudflare (_worker.js), chamada so em /api/*; o resto continua estatico
cp "$frontend/loway-ai.js" "$out/loway-ai.js"
# um arquivo so: a configuracao (modelos e limites) e a funcao, sem as exportacoes que so os testes usam
{ cat "$repo/loway/api/ai-config.js"; grep -v '^import .*"\./ai-config\.js";' "$repo/loway/api/worker.js"; } | sed -E 's/^export (const|function|async function) /\1 /' > "$out/_worker.js"
echo '{"version":1,"include":["/api/*"],"exclude":[]}' > "$out/_routes.json"
stamp=$( (git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S) | head -n1)
sed -E "s/^const VERSION = \"[^\"]*\";/const VERSION = \"waydocs-$stamp\";/" "$frontend/loway-sw.js" > "$out/loway-sw.js"
grep -q "waydocs-$stamp" "$out/loway-sw.js" || die "nao consegui carimbar a versao do service worker"
for f in app.html loway.js loway-notes.js; do
  sed "s/__BUILD__/$stamp/g" "$frontend/$f" > "$out/$f"
done
echo "service worker: waydocs-$stamp"

# ---- 4. biblioteca --------------------------------------------------------------------------------
log "4/5 Biblioteca (libraries/loway.qmdb)"
mkdir -p "$out/libraries"
if have python3; then
  src="$repo/web/library"
  if [ -d "$src" ]; then echo "origem: web/library/"; else src=$(mktemp -d); echo "origem: biblioteca vazia (as notas vivem no Firestore)"; fi
  python3 web/bundle.py "$src" "$out/libraries/loway.qmdb"
else
  [ -d "$repo/web/library" ] && die "web/library existe mas falta python3 para empacota-la"
  : > "$out/libraries/loway.qmdb"; echo "sem python3: biblioteca vazia"
fi

# ---- 5. headers e verificacao ----------------------------------------------------------------------
log "5/5 Cloudflare: _headers e verificacao"
have node || die "node nao encontrado: e ele que monta a Content-Security-Policy (scripts/csp.mjs)"
policy=$(node "$repo/scripts/csp.mjs" "$out") || die "nao consegui montar a Content-Security-Policy"
[ "${#policy}" -lt 1900 ] || die "Content-Security-Policy grande demais para uma linha do _headers (2000 caracteres)"
# .bin como application/wasm: e o tipo que faz o Cloudflare comprimir (application/octet-stream vai inteiro)
cat > "$out/_headers" <<EOF
/*
  Content-Security-Policy: $policy
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Cache-Control: no-cache

/*.wasm
  Content-Type: application/wasm
  Cache-Control: no-cache

/*.bin
  Content-Type: application/wasm
EOF

fail=0
for f in index.html app.html quiet_katex.js quiet_katex_bg.wasm quiet_mermaid.js quiet_mermaid_bg.wasm quiet_md.js quiet_md_bg.wasm loway.js loway-config.js loway-sync.js loway-notes.js loway-pointers.js loway-live.js loway-sheets.js loway-images.js avif/avif_enc.js avif/avif_enc.wasm quiet-ui.css doc-stack.js loway-theme.js loway-sw.js manifest.webmanifest libraries/loway.qmdb assets-late.bin guides.bin l10n-pt.bin; do
  [ -e "$out/$f" ] || { echo "FALTA: $f" >&2; fail=1; }
done
[ -s "$out/404.html" ] || { echo "FALTA: 404.html" >&2; fail=1; }
[ -s "$out/loway-files.js" ] || { echo "FALTA: loway-files.js" >&2; fail=1; }
for f in loway-ai.js _worker.js _routes.json; do [ -s "$out/$f" ] || { echo "FALTA: $f" >&2; fail=1; }; done
# os segredos do servidor (chaves de API inclusive) so existem no Cloudflare
if find "$out" -name '.dev.vars*' -o -name '.env*' | grep -q . || grep -rlE --include='*.js' --include='*.html' --include='*.json' '(^|[^A-Za-z0-9])sk-(proj-)?[A-Za-z0-9_-]{24,}' "$out" | grep -q .; then echo "segredo ou chave de API na saida" >&2; fail=1; fi
if grep -q "COLE" "$out/loway-config.js"; then echo "loway-config.js ainda tem valor de exemplo (COLE...)" >&2; fail=1; fi
grep -q "apiKey" "$out/loway-config.js" || { echo "loway-config.js sem firebaseConfig" >&2; fail=1; }
# nada sigiloso no que vai ao ar
if find "$out" \( -name '*.rules' -o -name '*adminsdk*' -o -name 'serviceAccount*' -o -name 'service-account*' -o -name '*.mjs' \) | grep -q .; then
  echo "arquivo que nao deveria ser publicado na saida:" >&2; find "$out" \( -name '*.rules' -o -name '*adminsdk*' -o -name 'serviceAccount*' -o -name 'service-account*' -o -name '*.mjs' \) >&2; fail=1
fi
# limite do Cloudflare Pages: 25 MiB por arquivo
big=$(find "$out" -type f -size +25M)
if [ -n "$big" ]; then
  echo "arquivos acima de 25 MiB (o Cloudflare Pages recusa):" >&2; echo "$big" | while read -r f; do ls -l "$f" >&2; done
  echo "dica: o build precisa do perfil web + wasm-opt (nao use FAST=1)." >&2; fail=1
fi
[ "$fail" = 0 ] || die "verificacao da saida falhou"

echo
echo "Pronto: $out"
du -sh "$out" | cut -f1 | sed 's/^/tamanho total: /'
ls -lh "$out/quiet_md_bg.wasm" | awk '{print "wasm: " $5}'
echo "arquivos: $(find "$out" -type f | wc -l)"
echo "Teste antes de ligar o dominio: wrangler pages deploy \"$out\" --project-name waydocs  (gera um endereco *.pages.dev)"
