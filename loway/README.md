# Waydocs e Quiet

O repositório de trabalho é `origin` (LowayTech/waydocs). A referência do Quiet é `upstream` (s1dashu/quiet-md). Compare os históricos a partir do ancestral comum. Um mesmo arquivo pode conter contribuições dos dois projetos.

## Onde trabalhar

| Parte | Local |
| --- | --- |
| Entrada do Waydocs, login, equipe e planilhas | `loway/web/` |
| Regras do Firestore e administração de membros | `loway/firebase/` |
| Sincronização do editor, presença e pastas | `src/app/loway.rs` |
| Ações do Waydocs no menu de criação | `src/folders/loway.rs` |
| Componentes, ícones e tema do Quiet | `src/design/`, `src/ui.rs`, `src/theme.rs` |
| Empacotamento do Waydocs | `scripts/build-web.sh` |

Use `bash scripts/build-web.sh dist-web` para montar o Waydocs. O script copia uma lista explícita de arquivos públicos. A pasta de administração e as regras do Firestore ficam fora de `dist-web`. Para administrar membros, execute os comandos descritos em `loway/firebase/members.mjs` a partir de `loway/firebase/`.

O botão Equipe usa o componente Button do Quiet nas barras de documentos e pastas. Ele chama `LOWAY_TOGGLE_TEAM` para abrir o painel. O login usa campos HTML com a tipografia e as dimensões do Quiet para funcionar antes do carregamento do editor.

O menu de criação usa o mesmo componente GPUI do Quiet para todas as opções. A ação Planilha está disponível quando o painel registra `LOWAY_CREATE_SHEET` para quem tem permissão de edição. Ela abre o formulário de nome. O Firestore continua validando cada gravação. As planilhas pertencem à equipe e ficam na coleção `sheets`. A pasta do documento atual não determina o destino.

A ação Database conserva o comportamento anterior do fork. No Waydocs web sem SQLite, ela abre a lista de planilhas. O aplicativo nativo conserva a criação de bancos de dados do Quiet.

## Atualizar a base

Comece com a árvore de trabalho limpa e a main sincronizada com o fork. Inspecione os dois lados antes de integrar.

```sh
git fetch origin main
git fetch upstream main
git log --oneline origin/main..upstream/main
git diff --stat upstream/main...origin/main
git merge-tree --write-tree --name-only origin/main upstream/main
```

Faça a integração em uma branch criada a partir de `origin/main`. Revise o menu, as traduções, as integrações do editor e os workflows mesmo quando o Git não indicar conflitos. Valide o build web e teste login, edição, sincronização e criação com perfis de leitura e edição antes de integrar na main.
