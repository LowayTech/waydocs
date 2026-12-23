# Development guidelines for contributors and agents

Read README.md and docs/ARCHITECTURE.md first. Keep AGENTS.md and CLAUDE.md identical whenever you edit either file.

## Current focus: preparing the first open-source release

Maintain the code, bundled guides, documentation and assets in this repository. The implementation and its `Theme` tokens are the reference for visual details. Resolve discrepancies in favor of the code.

## Product principles

- Preserve existing elements, their order, behavior, shortcuts and wording. Use the existing semantic Theme tokens.
- The sidebar sits directly on the window background without a panel, border or shadow. The note is a flat white surface flush with the top, right and bottom edges of the window, without gutters, rounded corners or borders; its left edge casts one faint shadow (`design::shadow::plane`) to set it apart from the sidebar. This is the only structural exception.

## Code

- **Do not run rustfmt.** Match the deliberately compact style and comment density of the surrounding code.
- **The document engine lives in `crates/core` (`fdl_core`) and is independent of GPUI.** Keep the model, format, editing engine, library, import and Markdown export there. Core modules may reference only other core modules within the workspace. UI code belongs in the root crate. See docs/ARCHITECTURE.md.
- **Features don't reach into the window.** `Workspace` (`app.rs`, its parts in `src/app/`) is the shell's: new code outside the shell never writes `impl Workspace` or names `app::Workspace`. A feature sends the shell a command or an event, or takes a hook the shell sets at the start; `tools/dsm/dsm.py --check` counts any that do (`workspace_outside_shell`). See docs/ARCHITECTURE.md, Layering.
- **Change document structure through `editor::Core`.** Call `checkpoint`, invoke the Core method, then call `Editor::changed()`. Add each new structural operation to the random choices in `step` in `fuzz_tests.rs`.
- Only blocks for which `BlockKind::nests()` is true and containers (quotes, callouts, column groups and columns) can have children. Code blocks contain neither styles nor inline objects.
- **Keep DocxXML output stable.** After reader or writer changes, `crates/core/tests/fixtures/all-blocks.xml` must still round-trip byte for byte. Add the canonical representation of each new block type to this fixture.
- Use `Theme::*` semantic color tokens first, then the `theme::craft` scale (e.g. `c(craft::N300)`). Use a hex value only for a measured color and cite its source. Use `design::shadow` for shadows, picking the level from its ladder (docs/design/DESIGN_SYSTEM.md, 阴影层级), and `ui::popover` / `ui::menu_row` for menus.
- Quiet's design system is `crate::design` (`src/design/`): shadcn/ui with Nova's colours and Vega's geometry, popovers and cards edged the affectUI way (one 0.5pt ring and a soft drop: `shadow::popover` / `shadow::frame`, not a border plus a shadow), settled 2026-11-22 in docs/design/DESIGN_SYSTEM.md. Corners hang off one base radius, `design::R`; to round the look, move a component up a step (`R - 2.` → `R + 2.`), not `R`. New and migrated UI uses its components (`Button`, `Popover`, `MenuItem`, `Field`, `Switch`, `Dialog`… — docs/design/COMPONENTS.md) and tokens (`design::{color, chip, geo, shadow}`), not `Theme` / `craft` or `ui::popover` / `ui::menu_row`; express states with `selected`, `disabled`, `destructive` rather than restyling hover. A missing value comes from shadcn (Nova for colour, Vega for size), not invented; add new components to the 组件库 panel (`src/gallery/`, opened alone with `scripts/components.sh`) with at least one live instance, and check them there, light and dark. The whole app is moved over except the board's Excalidraw chrome and a few one-off pieces (COMPONENTS.md lists them); `theme.rs` stays for the document, the sidebar and list rows.
- Look for new icons in Nucleo UI Outline 18 first, to match the existing set. If none fits, draw one and mark it as project artwork in a comment at the top of the SVG. Update the list and counts in THIRD_PARTY.md when adding or removing icons. The Nucleo license allows up to 100 icons in an open-source project.
- The vendored Zed tree is a pinned upstream snapshot plus patches. After editing it, run the `save` command in `tools/vendor-sync` to record the patch and update vendor/PATCHES.md. Patches keep their numbers; a new one takes `--number` from your line's range (see vendor/PATCHES.md). A failed `check` indicates unrecorded changes.
- Performance work starts from docs/performance/goals.md: the ten metrics, their targets and status, how each is measured, and the loop to follow (log each round in docs/performance/log.md). The nightly gate is docs/performance/gate.md.
- Increment `library_paths::FORMAT` if older versions would misread a library layout change. Add `#[serde(default)]` to all new Meta fields.

## Before committing

The checks come in three tiers (`scripts/check.py` picks what to run from the files changed since `origin/main`):

```sh
scripts/check.sh --dev [FILTER]   # while working: clippy, plus the tests whose names contain FILTER; seconds to a minute once warm
scripts/check.sh                  # before pushing your branch (the maintainer's pre-push hook runs it): clippy with zero warnings, tests and guide checks for what changed; one to two minutes
scripts/check.sh --full           # before a release: every test and both clippy passes in release, the web build, FDL_FUZZ_SEEDS=2000 random_edits
```

The first two build in the `quick` profile (Cargo.toml: the workspace at opt-level 1 and incremental, dependencies optimised) into `target/quick`. Only Markdown, `docs/` or `site/` changed: no Rust is built; only `cloud/`: its `npm test`. What the push tier leaves out (the release profile, clippy without `devtools`, Rust when no Rust changed) can be checked locally with --full. After changes to the editing engine, run more random seeds with `FDL_FUZZ_SEEDS=2000 cargo test --profile quick -p fdl_core random_edits`.

For refactors that only move code, compare before-and-after screenshots with `tools/harness/compare.py`. They must match pixel for pixel. See tools/harness/README.md. Once such a commit is on main, add it to `.git-blame-ignore-revs` so `git blame` skips it (run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once per clone).

To check every commit automatically, run `git config core.hooksPath scripts/hooks`.

Create commits only when the user explicitly requests one.

## CI do Waydocs

O produto publicado é web. Valide o editor no navegador com dados sintéticos, inclusive abertura, edição, salvamento e recarga. Para UI, anexe evidências nos temas claro e escuro. Não acesse documentos reais.
Confira o grafo com `python3 tools/dsm/dsm.py --check`, o Clippy wasm32 de quiet_md e quiet_web_sync e o build com `bash scripts/build-web.sh dist-web`. Consulte .github/workflows/ci.yml para os pré-requisitos. O merge em main pode publicar em produção. As instruções de release desktop abaixo se aplicam apenas a pedidos específicos de desktop.

## Releasing

The whole release process, from picking the commit to publishing and the AUR, is in docs/RELEASE.md; follow it step by step. Releases are cut from a `release/<version>` branch, never by pushing a version bump to main. Prepare a release only when the maintainer asks, and stop at the draft GitHub release unless told to publish.

## Protect user data

- Quiet runs as `quiet_md`. The default library at `~/Documents/Quiet.md` contains real user data (new installs default to `~/Documents/Quiet Notes`; an existing `Quiet.md` stays the default). Never commit, delete or modify its files. Leave other applications' processes and data alone. When terminating a process, match only a binary built from this repository.
- Launch or update the local preview with `scripts/preview.sh`. Its bundle is `dist-preview/Quiet.md Preview.app` so users can distinguish it from the installed app. It also uses the default library. It copies `target/release/quiet_md`; while iterating on the UI, build `cargo build --profile quick --bin quiet_md` (a one-line change rebuilds in seconds, about a minute in release) and run `PREVIEW_PROFILE=quick scripts/preview.sh`. On first launch, `src/guides.rs` populates an empty library with the compiled-in Getting Started guides and preserves existing libraries.
- Generate `shared-mock/library` from `shared-mock/guides/src/` (DocxXML guides, plus the Markdown, board and data-table examples copied as they are; `shared-mock/guides/tables.py` remakes the `.sqlite` ones, the example and the small table embedded in the data-table guide, with the `quiet` CLI) with `python3 shared-mock/guides/build.py <empty-directory>`. After guide changes, regenerate it and verify the round trip with `FDL_ROUNDTRIP_DIR=<directory> cargo test --release library_round_trips -- --ignored`. The Simplified Chinese guides (seeded when the interface is in Simplified Chinese) live in `shared-mock/guides/src/zh/` with the same file names and structure; build them into `shared-mock/library-zh` with `build.py --lang zh` (no `.assets`: they use the English library's images) and round-trip that directory too. Change both sets together. Document only implemented features and omit emoji icons from guide titles.
- After changing UI shown in the guides, retake the screenshots with `shared-mock/guides/shots/shots.sh`; with `HM=<Han Meimei's notes>` it also retakes the README's pictures and the guides' `home.jpg` (see the script's header). The shots are offscreen and `compose.py` puts them on the site's meadow.
- Always use a temporary library for tests and set `QUIET_MD_HOME` to its path.

## UI scripts

See tools/harness/README.md for the full rules.

- Use the simulated clipboard. Send `key cmd-v` only after `clip`.
- Avoid `activate`, which takes focus.
- Do not click Show in Finder under Settings › Library, Open in Finder in a folder page's menu, links, Web Search, Print or Quick Look.
- Do not use the `open` command. Use `pick` for file selection.
- Leave no test app running. A script quits the app when it ends (`FDL_KEEP_OPEN` keeps it); after a run, check that none of your own `quiet_md` processes are left.

## Environment

- The shell is zsh. Quote glob arguments such as `'--include=*.rs'` because unmatched globs raise errors.
- `grep` resolves to ugrep.
- On macOS, use `sed -i ''` for in-place editing.
- The `timeout` command is unavailable.

## Fluxo da LowayTech

- Consulte a issue e o [Kanban](https://github.com/orgs/LowayTech/projects/2). Adicione a tarefa a Backlog, atribua um responsável e registre critérios de aceite. Use Epics para agrupar sub-issues. Nunca implemente diretamente em um epic.
- Crie uma branch a partir de main seguindo as convenções abaixo. Preserve alterações locais e só publique mudanças autorizadas.
- Abra o PR para main com `Closes #123` no corpo. Mova a tarefa para In progress (PRs). Registre testes, riscos e como reverter. Só mova para Done após o merge e valide o aceite de todas as subtarefas antes de encerrar o epic.
- Em todo PR, exija CI verde, conversas resolvidas e aprovações humanas no último commit, conforme o risco. Os revisores são os dois devs que não são o autor entre @viniciusnevescosta, @yLeonw e @theaghatangelo.
  - **Uma aprovação:** mudanças claramente pequenas, como texto, documentação, cor e ajuste visual. Solicite revisão a um dos dois.
  - **Duas aprovações distintas:** login e autenticação, banco de dados, regras do Firebase, chaves e segredos, IA, publicação (CI/CD), sincronização ou risco de perda de dados, mudanças nestas regras e tudo o que não for claramente pequeno. Solicite revisão aos dois.
  - Em dupla, use pair-programming. Isso não reduz o número de aprovações.
- IA pode sugerir mudanças e apontar regressões com arquivo, linha, impacto e reprodução. Nunca aprove em nome de alguém, dispense revisão, ignore checks ou faça push direto em main. Pare antes do merge sem autorização explícita. Informe falhas e testes pendentes.

## Convenções obrigatórias da LowayTech

- **Conventional Commits** — escreva em inglês no formato `type(scope): description`. Use verbo no imperativo, sem ponto final. Exemplo: `fix(editor): prevent duplicate submissions`. Para quebra de compatibilidade, use `!` antes dos dois-pontos e explique em `BREAKING CHANGE:` no rodapé.
- **Conventional Branches** — use `type/numero-descricao-curta` com número real da issue, letras minúsculas sem acentos e palavras separadas por hífen. Exemplo: `fix/123-prevent-duplicate-submissions`. Não crie branches para epics.
- **Conventional Issues** — ao abrir uma issue, use `type(scope): resumo` em português. Exemplo: `fix(editor): impedir envios duplicados`. Inclua contexto, critérios de aceite verificáveis e passos de validação. Em bugs, inclua reprodução, esperado e observado. Para agrupamentos, use `epic(editor): ...` com a label epic e vincule subtarefas.
- O escopo é opcional. Tipos de commit e issue: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` ou `revert`. Para branches, use os mesmos tipos ou `feature`, `bugfix`, `hotfix` e `release`. Use o padrão de commits também no título do PR e no squash.

## Conventional Reviews

Todo comentário de revisão, humano ou de IA, segue Conventional Comments. Use `label (decorator): resumo` em português, com uma observação por comentário. O marcador entre parênteses é opcional. No corpo, indique evidência, impacto e uma forma de validar a correção. Comente na linha afetada sempre que possível.

- Use `issue` para defeito, `suggestion` para melhoria, `question` para dúvida, `nitpick` para detalhe, `praise` para acerto, `thought` para ideia, `chore` para manutenção e `note` para contexto.
- Marque impedimentos com `(blocking)` e use Request changes na revisão humana. Identifique sugestões opcionais com `(non-blocking)`. Use `(if-minor)` quando só valer a pena se for simples. Um comentário não conta como aprovação. IA não registra voto humano.
- `issue (blocking): o editor perde alterações ao recarregar a página` — reproduza com um documento de teste, indique o resultado e peça um teste de persistência.
- `suggestion (non-blocking): extraia a validação repetida para uma função`
- `question: qual teste cobre uma segunda tentativa após falha de rede?`
