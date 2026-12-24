# Waydocs e Quiet

O repositório de trabalho é `origin` (LowayTech/waydocs). A referência do Quiet é `upstream` (s1dashu/quiet-md). Compare os históricos a partir do ancestral comum. Um mesmo arquivo pode conter contribuições dos dois projetos.

## Onde trabalhar

| Parte | Local |
| --- | --- |
| Entrada do Waydocs, login, equipe e planilhas | `loway/web/` |
| Notas no Realtime Database e mudança de banco | `loway/web/loway-notes.js` |
| Leitura dos arquivos do Firestore | `loway/web/loway-files.js` |
| Painel da IA | `loway/web/loway-ai.js` |
| Funções na Cloudflare: chave dos cursores ao vivo e IA | `loway/api/worker.js` |
| Regras do Firestore e do Realtime Database, administração de membros | `loway/firebase/` |
| Sincronização do editor, presença e pastas | `src/app/loway.rs` |
| Ações do Waydocs no menu de criação | `src/folders/loway.rs` |
| Componentes, ícones e tema do Quiet | `src/design/`, `src/ui.rs`, `src/theme.rs` |
| Os mesmos componentes em CSS, para as telas em HTML | `loway/web/quiet-ui.css` |
| Empacotamento do Waydocs | `scripts/build-web.sh` |

Use `bash scripts/build-web.sh dist-web` para montar o Waydocs. O script copia uma lista explícita de arquivos públicos. A pasta de administração e as regras do Firestore ficam fora de `dist-web`. Para administrar membros, execute os comandos descritos em `loway/firebase/members.mjs` a partir de `loway/firebase/`.

### Cabeçalhos de segurança

O build grava em `_headers` uma Content-Security-Policy, montada por `scripts/csp.mjs`: só rodam os scripts do próprio site e os endereços listados ali (Firebase e Univer), e nenhum outro site pode abrir o Waydocs dentro de uma moldura. Os scripts escritos nas páginas HTML entram por hash, calculado no build. Quem passar a carregar código de outro endereço precisa incluí-lo em `script-src`. Atributos como `onclick="…"` não funcionam.

### Acesso e regras do Firestore

As regras (`loway/firebase/firestore.rules`) só aceitam contas com e-mail confirmado, porque qualquer pessoa consegue criar uma conta com o e-mail de outra. Definir a senha pelo link recebido confirma o e-mail. Quem entra sem ter confirmado vê uma tela para pedir esse link. As regras também conferem o formato, o tamanho, a data (sempre a do servidor), o apelido e a autoria de cada gravação.

O deploy do site não publica as regras. Antes de publicá-las, coloque a versão nova do site no ar e rode `node members.mjs unverified` em `loway/firebase/` para ver quem ainda não confirmou o e-mail: essas pessoas ficam sem acesso até confirmar.

Para testar as regras em um emulador local, rode `npm install` e `npm test` em `loway/firebase/`. É preciso ter Java 21 ou mais novo. O CI roda esses testes a cada PR e antes de publicar.

O botão Equipe usa o componente Button do Quiet nas barras de documentos e pastas. Ele chama `LOWAY_TOGGLE_TEAM` para abrir o painel. O login usa campos HTML com a tipografia e as dimensões do Quiet para funcionar antes do carregamento do editor.

## Interface em HTML

O login, o painel Equipe e as Planilhas são desenhados em HTML. Eles usam `loway/web/quiet-ui.css`, que traduz para CSS os tokens e componentes do design system do Quiet (`src/design/`, docs/design/COMPONENTS.md). Cada classe corresponde a um componente: `q-btn` (Button, com `primary`, `outline`, `secondary`, `ghost`, `destructive`, `link` e os tamanhos `lg`, `sm`, `tool`, `xs`), `q-field` (Field, Select e Textarea), `q-label`, `q-check`, `q-badge`, `q-kbd`, `q-avatar` (com `t0` a `t8`, as cores de Avatar::tinted), `q-dot`, `q-notice`, `q-seg` (Segmented), `q-card`, `q-popover`, `q-dialog`, `q-toast` e `q-empty`. Use essas classes em telas novas em vez de estilos próprios. O painel Equipe segue o layout da gaveta de Histórico de versões (`src/history/drawer.rs`).

O código Rust é a referência. Quando um valor do design system mudar, atualize também `quiet-ui.css`. O tema claro ou escuro acompanha o editor: `src/app/loway.rs` publica `window.LOWAY_DARK`, e `loway.js` aplica esse valor em `html[data-quiet]`. Até o editor carregar, `app.html` usa o tema do sistema.

O menu de criação usa o mesmo componente GPUI do Quiet para todas as opções. A ação Planilha está disponível quando o painel registra `LOWAY_CREATE_SHEET` para quem tem permissão de edição. Ela abre o formulário de nome. O Firestore continua validando cada gravação. As planilhas pertencem à equipe e ficam na coleção `sheets`. A pasta do documento atual não determina o destino.

O Waydocs não oferece bancos de dados, que dependem do SQLite: a opção não aparece no menu de criação, no menu "/" nem na importação de CSV. Quem só lê vê Planilhas no lugar de Planilha, para abrir a lista. A página Sincronização das configurações também não aparece, porque é da nuvem do Quiet. O aplicativo nativo conserva os dois.

## IA

O botão com a faísca, ao lado de Equipe, abre o painel da IA. A pessoa escreve um pedido ou escolhe uma função pronta (melhorar, corrigir, encurtar, alongar, simplificar, mudar o tom, resumir, listar pontos, extrair tarefas, explicar, virar tabela, traduzir, continuar, ideias, esboço, e-mail, post e pauta). A IA usa o trecho selecionado ou, sem seleção, a nota aberta. Dá para desmarcar esse uso em pedidos livres. A resposta só entra na nota quando a pessoa escolhe substituir a seleção ou inserir abaixo.

Cada nota tem a sua conversa. Todo pedido leva a versão atual da nota, o que já foi pedido, as respostas e quais delas entraram na nota, até 40.000 caracteres, do mais recente para o mais antigo. A conversa fica no `localStorage` do navegador, separada por conta e pelo caminho da nota. Ela não aparece para o time nem em outro computador, e recomeça se a nota for movida ou renomeada. Ficam guardados os últimos 40 pedidos de cada nota, sem o texto dela e sem as imagens. Limpar apaga a conversa da nota aberta.

O botão direito no texto abre o chat e, com um trecho selecionado, melhora, corrige ou traduz esse trecho (para o português ou, se já estiver em português, para o inglês). Sem seleção, melhora ou corrige o parágrafo clicado. A escolha já envia o pedido e gasta um da cota.

O navegador chama `/api/ai` com o token do Firebase. A função confere no Firestore se a conta é de um membro ativo e chama o provedor. As chaves ficam nos segredos do projeto `waydocs` no Cloudflare Pages e nunca vão para o navegador nem para o repositório. Só entram modelos gratuitos:

| Segredo | Modelos e pedidos por dia, do time todo | Renova |
| --- | --- | --- |
| `GEMINI_API_KEY` | Gemma 4 31B e 26B: 14.400 cada. Gemini 3.5 e 3.1 Flash-Lite: 500 cada. Gemini 4 Hydrogen, Helium, 3.8 Flash e 3.6 Flash: 20 cada, até metade por pessoa | Meia-noite no horário do Pacífico (04:00 ou 05:00 em Brasília) |
| `OPENROUTER_API_KEY` | Automático, GLM 5.3, Nemotron 3 Ultra, Gemma 4 31B e sorteado (`openrouter/free`): 50 somando todos, até 10 por pessoa | 00:00 UTC (21:00 em Brasília) |

A pessoa escolhe o modelo no painel, que mostra quantos pedidos já foram usados e quantos restam. Um modelo esgotado fica bloqueado até a renovação, e a função também recusa o pedido. O Automático tenta GLM 5.3, Nemotron e `openrouter/free`, nessa ordem, ou Gemma 4 e `openrouter/free` quando há imagem. Ele só passa ao próximo se o modelo estiver lotado ou fora do ar, e para se o limite for da conta. Cada tentativa conta no total do time, e o pedido conta uma vez para a pessoa.

A pessoa pode anexar ou colar uma imagem no pedido. O navegador a reduz antes de enviar, e ela não é salva na nota. GLM 5.3 e Nemotron só leem texto. No plano grátis, o Google e quem hospeda os modelos do OpenRouter podem guardar e usar o que é enviado. O painel avisa para não mandar dados sigilosos ou de clientes.

Tudo pode vir das variáveis do projeto no Cloudflare. O que não estiver lá usa o padrão de `loway/api/ai-config.js`. Os limites do Gemini foram conferidos em 22/12/2026 em medições de terceiros, porque o Google só mostra os valores de cada projeto em https://aistudio.google.com/rate-limit. Há também limites por minuto, que o painel não conta (5 pedidos nos modelos de 20 por dia). O GLM 5.3 sai do OpenRouter em 07/01/2027 e deixa de ser oferecido nesse dia.

Variáveis opcionais, que também só valem no próximo deploy:

- `AI_LIMITS`, por exemplo `{"gemini-3.8-flash": 8, "openrouter": 1000, "person": 100}`. O OpenRouter sobe para 1.000 por dia depois da compra de 10 créditos.
- `GEMINI_MODELS`, com ids separados por vírgula, substitui a lista do Gemini. Um modelo que o projeto não conhece começa com 20 pedidos por dia, também com até metade por pessoa. Se `AI_LIMITS` mudar o limite de um modelo desses, a metade acompanha.
- `OPENROUTER_MODELS` faz o mesmo no OpenRouter, e o Automático segue essa ordem, com até três tentativas. Só valem ids que terminam em `:free` e `openrouter/free`. Um modelo desconhecido entra como só texto.

Os pedidos são contados em `aiUsage` no Firestore antes de chamar o provedor, mesmo que a resposta falhe ou seja interrompida: `<dia>_<modelo>` é do time e `<dia>_<modelo>_<uid>` é da pessoa. As regras só deixam o contador subir de um em um. Publique `loway/firebase/firestore.rules` antes de usar a IA: sem o contador, ela não responde. Um membro ainda conseguiria aumentar o contador do time à mão, mas não diminuir.

Basta uma chave. Provedor sem chave não aparece no painel. Para cadastrar, rode `npx wrangler pages secret put GEMINI_API_KEY --project-name waydocs` ou use Settings › Variables and Secrets no painel da Cloudflare. O valor passa a valer no próximo deploy. Crie a chave do Gemini em um projeto sem faturamento ativado: com faturamento, o Google cobra pelos pedidos.

Para testar no computador, copie `loway/api/.dev.vars.example` para `.dev.vars` na raiz do repositório, preencha uma chave e rode `npx wrangler pages dev dist-web`. O Git ignora `.dev.vars`. Os testes são `node --test loway/tests/ai.test.mjs` e não chamam nenhum provedor.

## Pastas de projeto

As pastas de topo criadas no Waydocs (`/<projeto>`, ao lado da biblioteca `/Waydocs`) podem ser renomeadas e excluídas por quem tem perfil de edição. A biblioteca `/Waydocs` mantém o nome. Excluir pede confirmação e remove a pasta para todo o time. A pasta e tudo o que está dentro dela ficam marcados com `deleted: true` em `files`. Renomear grava o caminho novo e marca o antigo como excluído. Quem estiver com a pasta aberta a vê sair da barra lateral, sem salvar o que estava aberto nela.

## Várias pessoas na mesma nota

`loway/web/loway-sync.js` troca os arquivos com a coleção `files`. As regras são estas:

- Cada gravação de texto lê antes o documento no servidor, em uma transação, e junta as duas versões a partir do texto em comum. Isso custa uma leitura por gravação e não depende da presença, que pode estar atrasada.
- Quem renomeia um arquivo deixa o nome novo no campo `to` do documento antigo. O editor das outras pessoas renomeia a nota aberta e o que elas estavam digitando vai para o nome novo.
- Dois arquivos criados com o mesmo nome ao mesmo tempo ficam separados: o segundo recebe o próximo número livre.
- Ao recarregar ou fechar a página, o editor salva o que foi digitado. O que o Firestore não teve tempo de receber fica no `localStorage` (`waydocs.unsent.*`) por até uma semana e é enviado na visita seguinte. A nota que estava aberta naquela aba volta a abrir.
- Uma gravação recusada ou sem conexão continua na fila e é tentada de novo, com espera crescente. Enquanto isso, a página mostra um aviso com "Tentar agora" e "Baixar cópia".

Planilhas (`loway/web/loway-sheets.js`) juntam a gravação de cada pessoa célula por célula; se as duas mudaram a mesma célula, fica a de quem gravou por último.

Quando duas pessoas mudam as mesmas letras, fica o texto de quem gravou por último. Rode os testes com `node --test loway/tests/sync.test.mjs`.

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

Os cursores, os ponteiros e a lista de quem está online passam pelo Realtime Database do Firebase (`loway/web/loway-live.js`), que não cobra por leitura. Há uma sala por nota, em `rooms/<sala>/{uid}`, e uma do time, em `team/<sala>/{uid}`, com o apelido, a nota aberta e a linha em que a pessoa está. Cada conta grava no próprio registro, que o servidor remove quando a conexão cai e o navegador grava de novo ao reconectar.

Quem entra é decidido no servidor. O navegador pede uma chave em `/api/live` (`loway/api/worker.js`) com o token do Firebase, e a função só responde se a conta estiver ativa em `members`. O nome das salas é um hash dessa chave, que muda a cada 10 minutos. Quem for removido ou desativado não recebe a chave seguinte e fica de fora em até 10 minutos, sem depender do navegador de um administrador. As regras não deixam listar salas, e só grava nelas quem está ativo em `members` no Realtime Database, com o e-mail confirmado.

Para ligar:

1. Crie o Realtime Database no projeto do Firebase e confira `databaseURL` em `loway/web/loway-config.js`.
2. Em Realtime Database › Regras, publique `loway/firebase/database.rules.json`. O deploy do site não publica as regras. Antes, confira em Dados que `members` tem o time todo, o que "Mover as notas" faz (abaixo): quem não estiver lá fica na presença do Firestore.
3. Cadastre `LIVE_SECRET` no projeto `waydocs` do Cloudflare Pages, com 32 caracteres ou mais: `openssl rand -hex 32 | npx wrangler pages secret put LIVE_SECRET --project-name waydocs`. Vale no deploy seguinte. Trocar o segredo troca todas as salas.

Sem o segredo, sem resposta do banco em 6 segundos ou com a leitura ou a gravação recusada a qualquer momento, o navegador usa a presença do Firestore em `presence/{uid}`. Nela, cada gravação conta como uma leitura para cada pessoa com o app aberto, da cota de 50 mil por dia. Por isso a nota aberta é enviada na hora, o cursor a cada 5 segundos, o sinal de online a cada minuto, e os ponteiros do mouse não aparecem. Quem está em um modo não vê quem está no outro. O navegador mostra apenas os cursores das outras pessoas no mesmo documento.

O editor expõe os limites dos blocos visíveis em `LOWAY_NOW.rows`. O módulo `loway/web/loway-pointers.js` transmite a posição relativa dentro do bloco, em lotes de até seis amostras, com intervalo mínimo de 50 ms entre lotes. Um ponteiro desaparece após 4,5 segundos sem movimento. A posição é aproximada quando as linhas quebram em pontos diferentes. Quadros, tabelas independentes e planilhas ficam fora desse recurso.

Execute `node --test loway/tests/pointers.test.mjs loway/tests/live.test.mjs` para validar as coordenadas, o envio e a reconexão. Para conferir a interface, abra o mesmo documento em duas contas diferentes, mova o mouse sobre um parágrafo e role a outra janela. Ao trocar de documento, o ponteiro deve desaparecer.

## Notas no Realtime Database

As notas, as pastas e os quadros ficam em `files/<id>` no Realtime Database, que não cobra por leitura (`loway/web/loway-notes.js`). As imagens e os outros binários continuam na coleção `files` do Firestore, assim como tarefas, chat, comentários, planilhas e acessos. O caminho do arquivo decide o banco (`heavy`).

O registro `state/notes` diz que as notas já foram movidas. Sem ele, o app usa o Firestore para tudo. Para mover:

1. Publique `loway/firebase/database.rules.json` em Realtime Database › Regras.
2. Em Realtime Database › Dados, cadastre a si mesmo como administrador: em `members`, uma chave com o seu e-mail em minúsculas e com vírgula no lugar de cada ponto (`voce@exemplo,com`), contendo `active`: `true`, `role`: `"admin"` e `name`: o seu nome.
3. Depois do deploy, peça para todos recarregarem a página. Uma aba com a versão anterior continuaria gravando no Firestore.
4. No app, abra Equipe › Admin e use "Mover as notas". Não feche a aba até a página recarregar.

A mudança copia os acessos e as notas, lê tudo de volta e compara. Só então grava `state/notes`. As páginas abertas esperam uma pausa na digitação, enviam o que falta e recarregam. O que chegou ao Firestore durante esse tempo é juntado às notas novas. Nada é apagado do Firestore. Para voltar, apague `state/notes` no console: o app volta a usar as notas do Firestore, sem o que foi escrito depois da mudança.

- O navegador grava pela API REST, com todos os arquivos de uma gravação juntos. As regras só aceitam um arquivo com a versão seguinte à que está no banco (`v`). Se outra pessoa gravou antes, a gravação é recusada, o texto é lido de novo e as duas versões são juntadas.
- O que os outros escrevem chega pela conexão do SDK. Uma cópia fica no IndexedDB (`waydocs.notes.<uid>`), e ao abrir o app pede só o que mudou.
- As regras só aceitam contas com e-mail confirmado, porque qualquer pessoa consegue criar uma conta com o e-mail de outra. Definir a senha pelo link recebido confirma o e-mail. Quem entra sem ter confirmado vê uma tela para pedir esse link.
- Um arquivo que não dá para ler no Firestore, ou que as regras daqui não aceitam, não é copiado na mudança. O nome dele aparece no fim dela e no console do navegador.
- Quem está em `members` no Firestore sem um perfil conhecido entra na cópia como `viewer`, que é o que as regras do Firestore já permitem a essa pessoa.
- As regras do Realtime Database não leem o Firestore. Por isso há uma cópia de `members` lá, atualizada pela aba Admin. Se alguém mudar um acesso direto no console do Firestore, abra a aba Admin para a cópia ser corrigida.
- Os limites do plano gratuito passam a ser 1 GB guardado, 10 GB baixados por mês e 100 conexões ao mesmo tempo.
- Quem digita sem ninguém na mesma nota envia o texto a cada 5 segundos. Com mais alguém na nota, e por 30 segundos depois que a pessoa sai, o envio é imediato.

Execute `node --test loway/tests/notes.test.mjs` para validar. Ele repete os testes de `sync.test.mjs` sobre este banco e avalia as regras.

## Leituras do Firestore

O plano gratuito dá 50 mil leituras por dia para o time todo. Na primeira vez em um navegador, o app lê todos os documentos de `files` e os guarda no cache do Firestore. Depois disso, pede só o que mudou desde a última resposta confirmada do servidor (`waydocs.files.point` no `localStorage`) e confere a quantidade com uma contagem, que custa uma leitura a cada mil documentos. Se a contagem não bater, lê tudo de novo. Tarefas, chat, comentários e membros são lidos só quando a aba é aberta. Execute `node --test loway/tests/files.test.mjs` para validar.
