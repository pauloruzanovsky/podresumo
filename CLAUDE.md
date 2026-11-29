# Podlibris

Site com os livros citados nos podcasts, com a fala de quem citou e o minuto
exato no YouTube: **podlibris.com**. O carro-chefe é o **Os Sócios Podcast**
(Bruno e Malu Perini), com estantes menores de Modern Wisdom, The Tim Ferriss
Show e Huberman Lab. A pasta e o repositório ainda se chamam `podresumo`, o
nome antigo; não renomear (rotinas e caminhos dependem dele).

**Objetivo:** chamar a atenção do Bruno Perini e ganhar algum dinheiro com
afiliado da Amazon. A pergunta de produto é "o Perini abriria esse link no
celular e ficaria impressionado?", não completude técnica. O diferencial é a
citação com o minuto; o link viaja por WhatsApp, então Open Graph e celular
importam.

Fale com o Paulo em **português do Brasil**.

## Estrutura

- `web/` — site em Next.js 16 (App Router, Turbopack), Tailwind v4. Deploy na
  Vercel: **push no `master` vai direto pra produção**.
- `pipeline/` — Python (venv em `pipeline/.venv`): baixa transcrições do
  YouTube, extrai livros e citações com a API da Anthropic (Batch, Opus) e
  grava no Supabase. Rodar os módulos de dentro de `pipeline/`:
  `.venv/Scripts/python.exe -m flows.<nome>`.
- `supabase/` — schema e migrações (o Paulo roda as migrações no painel).
- `brand/` — identidade visual: SVGs do ícone, paleta, `gera_marca.py`.
  Guia da marca: https://claude.ai/artifact/4u5wMLfnsJDpq7DDfaRhBk
- `rodar-app.bat` — sobe o site local e abre o navegador.

Segredos ficam em `pipeline/.env` e `web/.env.local` (gitignored). Nunca
comitar chave.

## Fluxo de dados (pipeline/flows)

1. `catalogar_episodios` — cadastra a playlist inteira como `listed`.
2. `baixar_transcricoes` — baixa transcrições e marca `pending`. O YouTube
   bloqueia o IP depois de ~15 downloads (dura 2–15h); por isso roda em levas
   pequenas. Vai pela conexão direta; o proxy do `.env` (Webshare) é só
   reserva e entra quando o YouTube bloqueia. O #264 não tem legenda (pulado de propósito).
3. `reprocessar_batch` — extração paga. `--estimar` mede com count_tokens
   (grátis); `--enviar --novos` manda os `pending`; `--teto-brl` só envia se o
   pior caso couber; `--coletar ultimo` grava o resultado (`done`).
   Sem API: `--exportar --novos` grava os prompts em `respostas/assinatura/`,
   o Claude da assinatura escreve `<id>.json` ao lado e `--do-assinatura`
   valida no schema e grava (inválido fica `pending`).
4. `normalize_livros` — funde livros duplicados. `--auto` só junta o óbvio
   (`obvio()`: mesmo título e mesmo autor, coautoria que um nome cobre, pares
   de `ALIASES`; filme fica separado do livro homônimo) e lista os
   "DUVIDOSOS", que o painel conta pro Paulo decidir. A rotina de domingo roda
   `--auto --apply --sem-deploy`. **Sem `--auto`, nunca aplicar sem ler o
   plano**: já propôs fusão errada de homônimos (`TITULOS_HOMONIMOS`).
   Num grupo de `ALIASES` o título que fica é o primeiro da linha (o
   brasileiro), mas a entrada que fica é a mais citada, que herda capa e
   descrição das absorvidas: o slug dela é o que já circula. Alias com autores
   divergentes não funde no `--auto` (vai pros duvidosos). As grafias de
   `normalize_pessoas.ALIASES` valem aqui também. O site redireciona o slug
   do livro absorvido pro que ficou (`slugAbsorvido` em `web/lib/resolver.ts`,
   a partir de `titulo_alt`). Em 28/11/2026 foram 700 linhas fundidas de uma
   vez; a cópia de antes está em
   `pipeline/respostas/backups/antes-das-fusoes-2026-11-28.json`.
5. `backfill_capas` — capas via Open Library e Google Books;
   `capas_manuais.json` sobrepõe.
6. `preencher_slugs` — gera os endereços `/livro/<slug>` e `/episodio/<slug>`
   uma vez só; slug nunca é reescrito.
7. `newsletter` — monta o e-mail da semana (episódios **lançados** de segunda a
   domingo; no domingo, a própria semana) e deixa como **rascunho** no Resend
   (broadcast). Nasce na rotina de domingo, logo depois da extração;
   `--se-faltar` não duplica e `--substituir` refaz apagando o anterior.
   Nunca envia sozinho: o rascunho aparece no chat com um botão de aprovar, e
   só depois do clique do Paulo `--enviar <id>` manda pra lista. `--fala
   slug1,slug2` escolhe a fala de abertura e os livros seguintes; `--teste
   <email>` manda só pra um endereço. Envio previsto: terça de manhã.
8. `capas_podcasts` — arte de cada podcast, da busca da Apple Podcasts. Rodar
   uma vez ao cadastrar podcast novo.
9. `normalize_pessoas` — unifica grafias de convidado, autor e quem citou. A
   lista é à mão (`ALIASES`) e roda sozinha na coleta do lote.
10. `titulos_alt` — título PT e EN de cada livro em `titulo_alt` (pago, Batch;
    a busca do site usa). `--duplicatas` lista pares PT/EN do mesmo autor, que
    viram linhas de `ALIASES` em `normalize_livros`. Livro novo: `--enviar --novos`.
11. `pendencias` — relatório do que precisa de decisão humana. Só lê. A rotina
    de segunda publica na página privada:
    https://claude.ai/artifact/5Rq8ymcDLy5a8gAk5FMyf1
12. `painel` — painel de controle: rotinas (app e GitHub Actions), etapas de
    cada episódio da semana, acervo (Rodando, On hold ou Travado), newsletter e
    cartões de Supabase, Vercel (plano Pro desde nov/2026: gasto do mês contra
    o crédito de US$ 20, pela API de cobrança), Resend
    e Webshare. Só lê; grava `respostas/painel.json` e a página pronta
    `respostas/painel.html` (o modelo `pipeline/painel/modelo.html` com os dados
    embutidos). Serviço que não respondeu sai "não conferido", nunca "ok".
    Comentário no painel é respondido pela sessão em que o Paulo estiver
    trabalhando (ela liga a escuta com `ArtifactComments watch`); as rotinas
    desligam a escuta logo depois de publicar (passo 4 do PUBLICAR.md).
    Pedidos à mão (ex.: publicar um post) ficam em `pipeline/painel/lembretes.json`
    (`texto`, `prazo`, `link`, `ate`). Painel privado: https://claude.ai/artifact/N51qkMrsGWiZ4ejZs1f7Qm (receita
    de republicar em `pipeline/painel/PUBLICAR.md`). Segue as regras de
    github.com/rubenhassid1/grenade: cabeçalho com o pedido, título que diz o
    ponto, no máximo 4 seções, 5 itens por bloco e 1 tabela, cores do Claude.
13. `acervo` — extração do acervo antigo, à mão, em levas (`fila`, `leva`,
    `fim`, `estado`, `evento`, `cota`). Uma leva fecha com `fim --motivo`, quando
    a seguinte do mesmo podcast abre, ou quando todos os ids estão no site.

**Log de etapas:** `pipeline/etapas.py` grava `respostas/etapas.jsonl` (download,
transcrição com a via direta/proxy, extração, lote, slugs, capas, deploy,
rascunho e envio da newsletter, levas do acervo). É de onde o painel tira os
checks. Etapa nova do pipeline registra ali com `etapas.registra(tipo, ...)`.

## Regras que o Paulo pediu

- **Gasto com API:** antes de qualquer gasto, piloto pequeno, estimativa
  medida com count_tokens e ok explícito dele. Exceção: o lote semanal
  automático até **R$ 10**. Backfill de episódios antigos ou outro podcast
  precisam de ok. Reportar o custo real depois. Cancelar lote não garante
  custo zero.
- **Crédito do Max (desde 22/11/2026):** o plano dá US$ 100/mês de API
  (vale pro Batch, não pro Claude Code; vence a cada ciclo, sem acumular;
  ver em platform.claude.com → Billing → Créditos promocionais). O Paulo
  autorizou extrair tudo pela API até esgotar: as rotinas de download (acervo)
  e de domingo enviam com `--orcamento-brl 500 --orcamento-desde 2026-11-22`
  (`gasto_desde()` soma o custo real coletado e o pior caso do que falta
  coletar; ~US$ 90, pra nunca passar pro cartão). O lote do acervo usa
  `--marcador acervo` (`respostas/acervo/lote_api.txt`), separado do
  `ultimo_lote.txt` de domingo. Vence 08/12/2026 21h; depois as rotinas
  voltam à assinatura. Ciclo novo = nova data em `--orcamento-desde`.
- **Sempre o modelo mais novo:** o modelo e o preço ficam em
  `MODELO_PADRAO` e `PRECOS` (`transform/claude.py`). `confere_modelo()` para
  qualquer gasto se houver modelo mais novo da mesma família na API de modelos
  (o lote de out/2026 rodou no Opus 5 com o 5.5 no ar, mais barato: ~R$ 75 a
  mais). Antes de propor gasto, conferir a lista de modelos e os preços.
- **Resposta paga vai pro disco antes do banco:** `pipeline/respostas/<id>.json`
  (gitignored), e `--do-cache` regrava a partir dele. Nunca pagar duas vezes.
- **Nunca rodar `backfill_temas`.**
- *1984*, *Fahrenheit 451*, *A Odisseia* e *O Senhor dos Anéis* estão como
  tipo `outro` de propósito (eram referências a filme). Ler a citação antes de
  mudar o tipo de um livro.
- **Commit e push só quando ele pedir.** Antes de push, `npx next build` em
  `web/` tem que passar.
- Enviar e-mail ou mensagem em nome dele só com confirmação.

## Rotinas agendadas (app do Claude)

- `podresumo-baixar-transcricoes` — 8h e 20h: mantém o Supabase ativo (o plano
  grátis pausa por inatividade) e baixa uma leva de transcrições dos 4
  podcasts. Dos em inglês, só episódio a partir de 02/11/2026, com 45 min ou
  mais e sem "Essentials" (`--desde`, `--min-minutos`, `--excluir`). Episódio
  novo sempre primeiro; só na leva da manhã, de segunda a sábado e sem
  bloqueio, abre uma leva de 5 do acervo antigo (`flows.acervo`), baixa com
  `--sem-proxy` e extrai na assinatura (`--do-assinatura --sem-deploy`). No
  domingo, nada de acervo: o IP fica livre pros episódios da semana. Não gasta API.
  **Até 08/12/2026 (crédito do Max):** leva de 15 de manhã e 10 à noite (nada
  no sábado à noite nem no domingo), extração pelo lote da API com
  `--marcador acervo` e orçamento, coleta na hora com `--sem-deploy`.
- `podlibris-lote-semanal` — domingo 21h: extrai os episódios novos dos 4
  podcasts na assinatura (um subagente Opus por episódio; teste de 03/11
  empatou com a API). O que falhar vai pro lote da API, os mais recentes que
  cabem em R$ 10 no pior caso (`--ate-caber`), só lançados nos últimos 14
  dias (`--desde-dias 14`: acervo antigo nunca vai pra API); o resto espera a
  semana seguinte. Funde os livros duplicados óbvios (`normalize_livros --auto`). Episódio longo ≈ R$ 1 no pior caso. Depois busca capas, pede UM
  deploy com extração e capas juntas (`--sem-deploy` nos dois passos, depois
  `atualizar_site --agora`) e cria o rascunho da newsletter da semana, com o
  botão de aprovar no chat da rotina: o Paulo acha o rascunho e o site
  prontos na segunda de manhã. **Até 08/12/2026 (crédito do Max):** pula a
  assinatura, manda todos os pendentes pro lote da API com orçamento e coleta
  ali mesmo.
- `podlibris-newsletter-semanal` — segunda 9h: coleta o lote (a coleta já
  preenche os slugs), grava os títulos PT/EN da semana anterior e envia os dos
  livros novos (`titulos_alt`, só se a estimativa for até US$ 1), busca capas e
  só refaz o rascunho (`--substituir`) se a coleta gravou episódio; senão
  `--se-faltar` mantém o de domingo.
- `podlibris-painel` — todo dia às 4h: roda `flows.painel` e republica o
  painel de controle seguindo `pipeline/painel/PUBLICAR.md`. As rotinas de
  domingo e segunda também republicam no fim. Não gasta API.
- `podlibris-post-semanal` — segunda 10h30: prepara o post de LinkedIn da
  sexta (texto no estilo do Paulo, carrossel 1080×1350 renderizado pelo
  Chrome com `flows.posts render`) e a versão do Instagram (@podlibris, mesma
  sexta à noite: `instagram/legenda.txt` e os mesmos slides com "link na bio"
  no último), grava em `posts/<pasta>/`, marca
  "preparado" em `posts/calendario.json` e republica a página dos posts
  (https://claude.ai/artifact/9D5RAD7eHcEo1VDxENnD8c) e o painel, que mostra
  o pedido de revisar. Nunca posta. Não gasta API.
- GitHub Actions `manter-banco-ativo.yml` — acesso diário ao Supabase, de
  reserva.
- GitHub Actions `deploy-diario.yml` (7h) e `backup-banco.yml` (domingo 3h,
  exporta e criptografa as tabelas). `sync-podcasts.yml` está desligado.
- GitHub Actions `aquecer-cache.yml` — quando a Vercel termina um deploy,
  visita a home e tudo que ela linka (~80 páginas), porque deploy zera o
  cache e a primeira visita a um livro levava de 1,5 a 6 s.

## Site (web)

- Cores e tema: tokens em `web/app/globals.css` (`--tema-*`), claro e escuro
  pelo atributo `data-theme` no `<html>`; o script em
  `components/TrocaTema.tsx` decide antes de pintar. Use sempre as classes de
  tema (`bg-background`, `text-foreground`, `bg-accent`, `text-on-accent`…),
  nunca cor fixa, ou o tema escuro quebra.
- Ícone: `components/Logo.tsx` (mesmas medidas de `brand/gera_marca.py`).
  Favicon em `app/icon.svg`, ícone de celular em `app/apple-icon.tsx`, cartões
  de compartilhamento em `lib/og.tsx`.
- Podcasts escondidos, em inglês (fora do baralho da home) e apresentadores
  (fora dos rankings): `lib/podcasts.ts`.
- Podcast estrangeiro: `extract/transcript.py` pede o idioma original, porque a
  faixa "pt" do YouTube é tradução de máquina e a fala não seria literal.
  `reprocessar_batch` grava direto: podcast novo aparece no site na hora.
- **O site não lê o banco.** `web/scripts/retrato.mjs` roda antes do build
  (`npm run build`/`npm run dev`) e grava `web/retrato/dados.json` (gitignored,
  ~12 MB, sem transcrições); `lib/dados.ts` responde às mesmas consultas do
  supabase-js em memória, então as páginas só importam de `@/lib/dados`.
  Consulta nova que use filtro ou relação fora do que `lib/dados.ts` cobre
  lança erro: estender lá. Motivo: em 08/11/2026 o Supabase grátis (0,5 GB)
  travou por swap e Disk IO e derrubava as páginas fora do cache. Banco fora
  do ar no build da Vercel faz o build falhar e a versão no ar continua.
- Dado novo entra com deploy novo: `flows.atualizar_site` chama o deploy hook
  (`VERCEL_DEPLOY_HOOK` no `pipeline/.env`), no máximo 1 vez a cada 6 h, no fim
  da coleta, de `backfill_capas`, `descricoes` e `normalize_livros --apply`; o
  GitHub Actions `deploy-diario.yml` (mesmo hook como secret) pega o resto.
- Páginas e cartões usam `revalidate = false`: montados na primeira visita e
  guardados até o próximo deploy (os dados só mudam com deploy). Com 60 s e
  depois 1 dia, os robôs estouraram a cota grátis da Vercel em nov/2026 (695
  mil ISR writes de 200 mil, 4h06 de CPU de 4h). Não pôr prazo de volta, e
  não multiplicar deploys: cada um zera o cache. A Vercel conta 1 escrita a
  cada 8 KB, e quem mais gerava escrita eram robôs de IA (meta-webindexer,
  GPTBot): estão barrados em `app/robots.ts` desde 19/11/2026.
  Endereço antigo por id redireciona pro slug.
- Índices que rodam em toda página (pessoas, busca, menu, livros em comum)
  guardam o resultado com `umaVez` (`lib/umaVez.ts`), na memória da instância.
  **Não usar `unstable_cache`**: o cache de dados da Vercel sobrevive ao
  deploy, e de 08/11 a 29/11/2026 o índice de pessoas ficou parado, com mais
  da metade das páginas `/pessoa/<slug>` em "Pessoa não encontrada" (o build
  local repetia o erro por causa de `web/.next/cache/fetch-cache`).
- **Teia (`/teia`)**: todos os livros e episódios como pontos, um fio por
  citação (estilo grafo do Obsidian). `web/scripts/teia.mjs` roda no build
  depois do retrato, calcula as posições (ForceAtlas2, ~30 s; pula se o
  retrato e o script não mudaram) e grava arquivos estáticos em
  `web/public/teia/` (gitignored): `grafo.json` (~1,4 MB, ~630 KB comprimido),
  `falas/<n>.json` (a fala e quem citou, 64 fatias baixadas sob demanda) e
  `previa.json`; pro servidor, `retrato/teia-{meta,previa,grafo}.json`
  (`lib/teia.ts`). O navegador só desenha: `components/teia/motor.ts` (sigma
  **v3**, WebGL; a v4 reescreveu a API) e `components/Teia.tsx`, que mora no
  `app/teia/layout.tsx` (as páginas só dão título e cartão).
  - Decisões do Paulo: pontos = livros + episódios, sem os de tipo `outro`;
    cor por podcast (`CORES` em `teia.mjs`, por parentesco) e ouro pro livro
    citado em 2+ podcasts; capas surgem com o zoom (canvas 2D por cima, porque
    o Google Books não manda CORS); sempre escura (`data-theme="dark"` na
    caixa); tamanho do livro conta só citação de fora da casa (`lib/casa.mjs`,
    que `lib/podcasts.ts` reexporta).
  - Uma busca só (livro, autor, pessoa, episódio, com abas por tipo) em vez de
    um filtro por tipo: lista suspensa de 7 mil itens ninguém rola. Autor e
    pessoa acendem um grupo de pontos. O mouse sobre uma linha do cartão marca
    o ponto na teia.
  - Barra de baixo, três modos: **Período** (atalhos de 7/30/365 dias, datas à
    mão pela data de lançamento do episódio, lista dos livros do período e o
    play que mostra a teia crescendo desde 2015), **Caminho** (o mais curto
    entre dois livros, por busca em largura; a teia fica acesa enquanto se
    escolhe, o primeiro livro só é marcado, e a barra oferece os mais citados
    como atalho) e **Passeio** (o primeiro colocado de cada coisa: livro,
    autor, podcast que mais cita, o Os Sócios, episódio, ponte e convidado,
    em `montaPasseio`).
  - Os números da legenda acompanham o que está aberto: com um livro, em
    quantos episódios de cada podcast ele foi citado (`recorte`).
  - Endereços: `/teia/livro/<slug>`, `/teia/episodio/<slug>` e
    `/teia/pessoa/<slug>` (`app/teia/[tipo]/[slug]`: noindex, fora do sitemap,
    com cartão de WhatsApp próprio de 100 a 200 KB, que é o que o botão de
    compartilhar manda), `/teia?autor=`, `?caminho=a~b`, `?dias=7` e
    `?desde=&ate=`. A chamada da home não destaca ninguém (o link "A teia de
    Bruno Perini" saiu a pedido do Paulo em 28/11); `/teia/pessoa/bruno-perini`
    continua existindo como qualquer outra pessoa.
  - Também: chamada na home (`ChamadaTeia`, com capas), mini-teia em SVG na
    página do livro (`MiniTeia`, sem JavaScript), "Ver na teia" na página de
    pessoa e o cartão geral (`app/teia/opengraph-image.tsx`, ~350 KB: com todos
    os fios passava de 1 MB, medir antes de pôr detalhe).
  - Newsletter na teia: o botão ao lado da busca (só o envelope no celular)
    abre um balão com o formulário (`<Newsletter variante="teia">`), porque a
    teia cobre a tela e esconde o rodapé. Em `/en/graph` o balão é em inglês e
    a inscrição vai pra lista em inglês; lá o botão só aparece com
    `RESEND_SEGMENT_ID_EN` na Vercel (a página é estática: variável nova pede
    deploy novo).
  - Camada criada com `renderer.createCanvas` precisa de tamanho de tela
    posto à mão (o sigma só cuida das dele): sem isso, em celular as capas
    saíam fora do lugar.
  - Números em volta, só em tela larga (1400×660 ou mais;
    `components/teia/Paineis.tsx`): à direita os mais citados (livros,
    autores) e quem mais cita (pessoas, **com os apresentadores**, a pedido do
    Paulo: é onde o Perini aparece), à esquerda o tamanho do acervo e as citações por
    ano (tocar num ano abre o período) e, quando cabe entre o gráfico e a
    legenda, "Chegou esta semana": as capas dos livros dos episódios dos
    últimos 7 dias (sem episódio na semana, vira o mês), com um balão ao
    lado dizendo quem citou e em que episódio. Acompanham o filtro da legenda e saem
    de cena no passeio; o cartão abre no lugar do ranking. Com um período
    escolhido o ranking fica e vira o ranking do período (a lista inteira
    abre por "Ver a lista"). No celular nada disso cabe: um aviso
    dispensável sugere abrir no computador. Um botão junto do
    zoom esconde os dois. No ranking por podcast o livro do apresentador não
    conta no programa dele (`grafo.casa`).
  - Tamanho das capas na teia inteira: acompanha o ponto, com piso de 17 px,
    vezes (citações ÷ 20) elevado a `ENFASE_DAS_CAPAS` (`motor.ts`; 0,35 em
    29/11/2026, escolhido pelo Paulo). `?ajuste=1` no endereço mostra um
    controle deslizante pra experimentar outro valor olhando a teia.
  - Com um podcast aceso na legenda ou um período escolhido, o tamanho do
    livro (ponto, capa e nome) conta só as citações daquele recorte
    (`pesosDoRecorte` em `motor.ts`): no Os Sócios o maior é Pai Rico, Pai
    Pobre, não a Bíblia; em 2021, o mais citado em 2021. É automático, sem
    botão, pra bater com o ranking ao lado, que já seguia o filtro. Na
    animação do período os pontos crescem com as citações chegando.
  - **Em inglês: `/en/graph`** (desde 29/11/2026, a única parte do site em
    inglês; nasceu pro post no Twitter). A mesma tela (`<Teia idioma="en">`)
    com outro grafo: `teia.mjs` gera as duas variantes, e a em inglês só tem
    os 5 podcasts de `PODCASTS_EM_INGLES`, com desenho próprio, em
    `public/teia/en/` e `retrato/teia-en-*.json`. Nenhuma frase mora no
    componente: todas vêm de `lib/teiaTextos.ts` (PT e EN lado a lado; texto
    novo entra lá nas duas línguas). Título, descrição e cartões de
    compartilhar das duas ficam em `lib/teiaCartoes.tsx`.
    - Título em inglês: `titulo_original`, senão o `titulo_alt` com cara de
      inglês, senão a lista à mão `TITULOS_EM_INGLES` (`teia.mjs`); autores
      em `AUTORES_EM_INGLES` (Platão vira Plato). Em 29/11/2026 a lista
      ganhou os 137 que ainda saíam em português; livro novo sem título em
      inglês entra lá. Uns 30 já existiam no banco com o título em inglês e
      aparecem como dois pontos de mesmo nome até a fusão em `normalize_livros`.
    - Endereços: `/en/graph/book|episode|person/<slug>`, `?author=`,
      `?path=a~b`, `?days=`, `?from=&to=`. O slug do livro sai do título em
      inglês (`atomic-habits`); o slug em português também abre.
    - Capas: `scripts/capas-en.json` (comitado) sobrepõe a capa do banco, que
      é a da edição brasileira. `node scripts/capas-en.mjs` procura na Open
      Library as que faltam (grátis, à mão, depois de `teia.mjs`).
    - Os cartões não levam às páginas de livro, episódio e pessoa (são em
      português): o botão do episódio abre o YouTube e o do autor busca na
      Amazon. Comprar vai pra amazon.com, com `NEXT_PUBLIC_AMAZON_TAG_US`
      quando existir (sem ela o link funciona, mas não paga comissão).
    - O menu do topo troca por `PorIdioma` (tudo sob `/en` é inglês) e
      `LinguaDaPagina` acerta o `lang` do `<html>`. O passeio em inglês não
      tem a parada do Os Sócios, que não está nesse grafo.
- Newsletter: inscrição em `/api/inscrever` manda o link assinado
  (`lib/confirmacao.ts`); o contato só entra no segmento do Resend pelo botão de
  `/confirmar`. Precisa de `RESEND_API_KEY`, `RESEND_SEGMENT_ID` e
  `NEWSLETTER_SEGREDO`. Inscrição em inglês (só pela teia em `/en/graph`,
  desde 29/11/2026): o pedido leva `idioma: "en"`, o e-mail de confirmação sai
  em inglês, o link assinado carrega a língua e abre `/en/confirm`, e o
  contato entra em outro segmento, `RESEND_SEGMENT_ID_EN`. A edição em inglês
  ainda não existe: `flows.newsletter` só monta e envia a do segmento em
  português.
- Afiliado Amazon: `NEXT_PUBLIC_AMAZON_TAG` na Vercel (`AMAZON_TAG` no
  pipeline, pra newsletter). A loja dos EUA é outra conta (Amazon Associates
  US) e outra variável, `NEXT_PUBLIC_AMAZON_TAG_US`: com ela aparece o segundo
  botão nas páginas de livro citado em inglês e os links de `/en/graph` passam
  a pagar. Em 29/11/2026 ainda não existia.
- O dev server às vezes serve CSS velho: parar, apagar `web/.next/dev` e subir
  de novo.
