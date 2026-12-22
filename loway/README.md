# Waydocs e Quiet

O repositório de trabalho é `origin` (LowayTech/waydocs). A referência do Quiet é `upstream` (s1dashu/quiet-md). Compare os históricos a partir do ancestral comum. Um mesmo arquivo pode conter contribuições dos dois projetos.

## Onde trabalhar

| Parte | Local |
| --- | --- |
| Entrada do Waydocs, login, equipe e planilhas | `loway/web/` |
| Painel da IA | `loway/web/loway-ai.js` |
| Função da IA na Cloudflare | `loway/api/worker.js` |
| Regras do Firestore e do Realtime Database, administração de membros | `loway/firebase/` |
| Sincronização do editor, presença e pastas | `src/app/loway.rs` |
| Ações do Waydocs no menu de criação | `src/folders/loway.rs` |
| Componentes, ícones e tema do Quiet | `src/design/`, `src/ui.rs`, `src/theme.rs` |
| Os mesmos componentes em CSS, para as telas em HTML | `loway/web/quiet-ui.css` |
| Empacotamento do Waydocs | `scripts/build-web.sh` |

Use `bash scripts/build-web.sh dist-web` para montar o Waydocs. O script copia uma lista explícita de arquivos públicos. A pasta de administração e as regras do Firestore ficam fora de `dist-web`. Para administrar membros, execute os comandos descritos em `loway/firebase/members.mjs` a partir de `loway/firebase/`.

O botão Equipe usa o componente Button do Quiet nas barras de documentos e pastas. Ele chama `LOWAY_TOGGLE_TEAM` para abrir o painel. O login usa campos HTML com a tipografia e as dimensões do Quiet para funcionar antes do carregamento do editor.

## Interface em HTML

O login, o painel Equipe e as Planilhas são desenhados em HTML. Eles usam `loway/web/quiet-ui.css`, que traduz para CSS os tokens e componentes do design system do Quiet (`src/design/`, docs/design/COMPONENTS.md). Cada classe corresponde a um componente: `q-btn` (Button, com `primary`, `outline`, `secondary`, `ghost`, `destructive`, `link` e os tamanhos `lg`, `sm`, `tool`, `xs`), `q-field` (Field, Select e Textarea), `q-label`, `q-check`, `q-badge`, `q-kbd`, `q-avatar` (com `t0` a `t8`, as cores de Avatar::tinted), `q-dot`, `q-notice`, `q-seg` (Segmented), `q-card`, `q-popover`, `q-dialog`, `q-toast` e `q-empty`. Use essas classes em telas novas em vez de estilos próprios. O painel Equipe segue o layout da gaveta de Histórico de versões (`src/history/drawer.rs`).

O código Rust é a referência. Quando um valor do design system mudar, atualize também `quiet-ui.css`. O tema claro ou escuro acompanha o editor: `src/app/loway.rs` publica `window.LOWAY_DARK`, e `loway.js` aplica esse valor em `html[data-quiet]`. Até o editor carregar, `index.html` usa o tema do sistema.

O menu de criação usa o mesmo componente GPUI do Quiet para todas as opções. A ação Planilha está disponível quando o painel registra `LOWAY_CREATE_SHEET` para quem tem permissão de edição. Ela abre o formulário de nome. O Firestore continua validando cada gravação. As planilhas pertencem à equipe e ficam na coleção `sheets`. A pasta do documento atual não determina o destino.

O Waydocs não oferece bancos de dados, que dependem do SQLite: a opção não aparece no menu de criação, no menu "/" nem na importação de CSV. Quem só lê vê Planilhas no lugar de Planilha, para abrir a lista. A página Sincronização das configurações também não aparece, porque é da nuvem do Quiet. O aplicativo nativo conserva os dois.

## IA

O botão com a faísca, ao lado de Equipe, abre o painel da IA. A pessoa escreve um pedido ou escolhe uma função pronta (melhorar, corrigir, encurtar, alongar, simplificar, mudar o tom, resumir, listar pontos, extrair tarefas, explicar, virar tabela, traduzir, continuar, ideias, esboço, e-mail, post e pauta). A IA usa o trecho selecionado ou, sem seleção, a nota aberta. Dá para desmarcar esse uso em pedidos livres. A resposta só entra na nota quando a pessoa escolhe substituir a seleção ou inserir abaixo.

O navegador chama `/api/ai` com o token do Firebase. A função confere no Firestore se a conta é de um membro ativo e chama o provedor. As chaves ficam nos segredos do projeto `waydocs` no Cloudflare Pages e nunca vão para o navegador nem para o repositório:

| Segredo | Provedor | Modelo padrão | Variável para trocar o modelo |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Gemini | `gemini-3.8-flash` | `GEMINI_MODEL` |
| `OPENAI_API_KEY` | OpenAI | `gpt-6-luna` | `OPENAI_MODEL` |
| `DEEPSEEK_API_KEY` | DeepSeek | `deepseek-flash` | `DEEPSEEK_MODEL` |

Basta uma chave. Provedor sem chave não aparece no painel. Para cadastrar, rode `npx wrangler pages secret put GEMINI_API_KEY --project-name waydocs` ou use Settings › Variables and Secrets no painel da Cloudflare. O valor passa a valer no próximo deploy. Não há limite de uso por pessoa: defina um teto de gasto na conta de cada provedor.

Para testar no computador, copie `loway/api/.dev.vars.example` para `.dev.vars` na raiz do repositório, preencha uma chave e rode `npx wrangler pages dev dist-web`. O Git ignora `.dev.vars`. Os testes são `node --test loway/tests/ai.test.mjs` e não chamam nenhum provedor.

## Pastas de projeto

As pastas de topo criadas no Waydocs (`/<projeto>`, ao lado da biblioteca `/Waydocs`) podem ser renomeadas e excluídas por quem tem perfil de edição. A biblioteca `/Waydocs` mantém o nome. Excluir pede confirmação e remove a pasta para todo o time. A pasta e tudo o que está dentro dela ficam marcados com `deleted: true` em `files`. Renomear grava o caminho novo e marca o antigo como excluído. Quem estiver com a pasta aberta a vê sair da barra lateral, sem salvar o que estava aberto nela.

## Idioma

O idioma escolhido em Configurações fica na conta, em `prefs/{uid}` no Firestore, e acompanha a pessoa em qualquer navegador. Uma cópia no `localStorage` abre o editor já nesse idioma. A coleção depende das regras atuais de `loway/firebase/firestore.rules`.

## Imagens no Firestore

As imagens (`png`, `jpg`, `webp`, `bmp`) vão para a coleção `files` em AVIF, com o lado maior em 1600 px (depois 1100 e 800 px, até caberem no limite de 700 KB). O caminho continua o mesmo, e o navegador que inseriu a imagem guarda o original. A codificação roda em um Web Worker (`loway/web/loway-images.js`) com o codificador do jSquash vendorizado em `loway/web/avif/`, para não travar o editor. Se o worker não carregar, a imagem vai em WebP, ou em JPEG no Safari, que não gera WebP. Quando uma imagem em AVIF chega do Firestore, ela é convertida para WebP (PNG no Safari) antes de entrar no editor, porque o decodificador do editor não lê AVIF. Uma imagem que ficaria maior em AVIF vai como está.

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

## Cursores compartilhados

Os cursores e ponteiros passam pelo Realtime Database do Firebase (`loway/web/loway-live.js`), em `rooms/<hash do documento>/{uid}`. Cada conta grava no próprio registro, que o servidor remove quando a conexão cai e o navegador grava de novo ao reconectar. O banco precisa existir no projeto do Firebase, com o endereço em `databaseURL` (`loway/web/loway-config.js`) e as regras de `loway/firebase/database.rules.json` publicadas. O deploy do site não cria o banco nem publica as regras. Pelas regras atuais, qualquer conta autenticada que saiba o identificador da sala pode lê-la, mesmo sem ser membro ativo.

Se o banco não responder em 6 segundos ou recusar a gravação, o navegador usa a presença do Firestore em `presence/{uid}`, que também alimenta a aba Pessoas. Pelas regras atuais, todos os membros ativos podem ler essa presença. O navegador mostra apenas os ponteiros das outras pessoas no mesmo documento.

O editor expõe os limites dos blocos visíveis em `LOWAY_NOW.rows`. O módulo `loway/web/loway-pointers.js` transmite a posição relativa dentro do bloco, em lotes de até seis amostras, com intervalo mínimo de 50 ms entre lotes (400 ms pelo Firestore). Um ponteiro desaparece após 4,5 segundos sem movimento. A posição é aproximada quando as linhas quebram em pontos diferentes. Quadros, tabelas independentes e planilhas ficam fora desse recurso.

Execute `node --test loway/tests/pointers.test.mjs loway/tests/live.test.mjs` para validar as coordenadas, o envio e a reconexão. Para conferir a interface, abra o mesmo documento em duas contas diferentes, mova o mouse sobre um parágrafo e role a outra janela. Ao trocar de documento, o ponteiro deve desaparecer.
