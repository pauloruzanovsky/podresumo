/**
 * Os textos da teia nas duas línguas: a do site (/teia) e a versão em inglês
 * (/en/graph), que só tem os podcasts em inglês (scripts/teia.mjs). Tudo que a
 * tela, os títulos e os cartões de compartilhar escrevem sai daqui; o
 * componente não tem frase solta. Sem `node:fs`, pra entrar no navegador.
 *
 * Em inglês "citação" é "mention" (o livro foi mencionado no episódio) e a
 * teia é "the graph", como o Obsidian chama a dele.
 */

export type IdiomaTeia = "pt" | "en";

const conta = (local: string) => {
  const n = (v: number) => v.toLocaleString(local);
  return { n, plural: (v: number, um: string, varios: string) => `${n(v)} ${v === 1 ? um : varios}` };
};

function monta(idioma: IdiomaTeia) {
  const en = idioma === "en";
  const local = en ? "en-US" : "pt-BR";
  const { n, plural } = conta(local);
  const data = (d: string, opcoes: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T12:00:00`).toLocaleDateString(local, opcoes);

  const eps = (v: number) => (en ? plural(v, "episode", "episodes") : plural(v, "episódio", "episódios"));
  const livros = (v: number) => (en ? plural(v, "book", "books") : plural(v, "livro", "livros"));
  const livrosCitados = (v: number) =>
    en ? plural(v, "book mentioned", "books mentioned") : plural(v, "livro citado", "livros citados");
  const citacoes = (v: number) => (en ? plural(v, "mention", "mentions") : plural(v, "citação", "citações"));

  return {
    idioma,
    local,
    /** Os endereços: a base, o nome de cada tipo de ponto e os parâmetros. */
    rota: en
      ? { base: "/en/graph", livro: "book", episodio: "episode", pessoa: "person", autor: "author", caminho: "path", dias: "days", desde: "from", ate: "to" }
      : { base: "/teia", livro: "livro", episodio: "episodio", pessoa: "pessoa", autor: "autor", caminho: "caminho", dias: "dias", desde: "desde", ate: "ate" },
    /** Onde scripts/teia.mjs grava o grafo, as falas e a prévia desta teia. */
    arquivos: en ? "/teia/en" : "/teia",
    /** A loja em que o botão de comprar procura. */
    loja: (en ? "us" : "br") as "us" | "br",

    n,
    eps,
    livros,
    livrosCitados,
    citacoes,
    /** "12 de mar. de 2024" */
    dataCurta: (d: string | 0) => (d ? data(d, { day: "2-digit", month: "short", year: "numeric" }) : null),
    /** "2021-03-31" → "mar. de 2021", o mostrador da animação. */
    mes: (d: string) => data(`${d.slice(0, 7)}-15`, { month: "short", year: "numeric" }),

    // ------------------------------------------------------------ a tela
    titulo: en
      ? "The Podlibris graph: books and podcast episodes linked by mentions"
      : "A teia do Podlibris: livros e episódios ligados por citações",
    montando: en ? "Building the graph…" : "Montando a teia…",
    resumo: (l: number, e: number, c: number) =>
      en
        ? `${n(l)} books and ${n(e)} episodes, linked by ${n(c)} mentions.`
        : `${n(l)} livros e ${n(e)} episódios, ligados por ${n(c)} citações.`,
    erroTitulo: en ? "The graph couldn't open on this device." : "A teia não abriu neste aparelho.",
    erroTexto: en
      ? "It needs WebGL, which this browser didn't allow. Try another browser or device."
      : "Ela precisa de WebGL, que este navegador não liberou. Os mesmos livros estão nas estantes.",
    /** Só em português: as estantes ainda não têm versão em inglês. */
    verEstantes: en ? null : "Ver as estantes",
    dica: en ? "Every dot is a book or an episode; every thread, a mention." : "Cada ponto é um livro ou episódio; cada fio, uma citação.",
    dicaToque: en ? "Zoom in and tap a dot." : "Aproxime e toque num ponto.",
    /** Só em tela estreita: os rankings e os gráficos em volta não cabem no celular. */
    telaGrande: en
      ? "For a better experience, open the graph on a bigger screen."
      : "Para uma experiência melhor, abra a teia numa tela maior.",
    fecharAviso: en ? "Dismiss" : "Dispensar o aviso",
    /**
     * O botão ao lado da busca e o balão que ele abre. Em inglês a inscrição
     * vai pra outra lista e recebe a edição em inglês (app/api/inscrever);
     * `form` são os textos de components/Newsletter, que em português já os tem.
     */
    newsletter: {
      botao: "Newsletter",
      dica: en ? "Get the new books by email, every week" : "Receber os livros novos por e-mail, toda semana",
      fechar: en ? "Close" : "Fechar",
      form: en
        ? {
            titulo: "New books, every week",
            texto: "One email a week: who mentioned each book, and the minute to hear it.",
            campo: "Your email",
            exemplo: "you@email.com",
            enviar: "Sign me up",
            enviando: "Sending…",
            okTitulo: "Almost there — check your inbox.",
            okTexto: "We sent you a confirmation link. You're only subscribed after the click.",
            erro: "We couldn't sign you up right now. Try again.",
            semConexao: "No connection. Try again.",
          }
        : undefined,
    },
    aproximar: en ? "Zoom in" : "Aproximar",
    afastar: en ? "Zoom out" : "Afastar",
    verInteira: en ? "See the whole graph" : "Ver a teia inteira",
    /** Controle de teste (?ajuste=1): o quanto a capa do livro mais citado cresce. */
    ajusteCapas: en ? "Cover size by mentions" : "Tamanho das capas por citação",
    aberto: en ? "What's open on the graph" : "O que está aberto na teia",
    fechar: en ? "Close" : "Fechar",
    compartilhar: en ? "Share this view of the graph" : "Compartilhar esta vista da teia",
    linkCopiado: en ? "Link copied" : "Link copiado",

    // ------------------------------------------------------------ a busca
    buscar: en ? "Search books, authors, people or episodes" : "Buscar livro, autor, pessoa ou episódio",
    buscarLivro: en ? "Search for a book for the path" : "Buscar um livro pro caminho",
    buscarRotulo: en ? "Search the graph" : "Buscar na teia",
    nada: en ? "Nothing on the graph by that name." : "Nada na teia com esse nome.",
    abas: en
      ? { tudo: "All", l: "Books", a: "Authors", p: "People", e: "Episodes" }
      : { tudo: "Tudo", l: "Livros", a: "Autores", p: "Pessoas", e: "Episódios" },
    livro: en ? "Book" : "Livro",
    episodio: en ? "Episode" : "Episódio",
    autor: en ? "Author" : "Autor",
    pessoa: en ? "Person" : "Pessoa",
    livrosNaTeia: (v: number) => (en ? `${livros(v)} on the graph` : `${livros(v)} na teia`),
    citouLivros: (v: number) => (en ? `mentioned ${livros(v)}` : `citou ${livros(v)}`),

    // ------------------------------------------------------------ a legenda
    ponte: en ? "On more than one podcast" : "Em mais de um podcast",
    recorte: en
      ? {
          livro: "episodes of this podcast that mentioned the book",
          episodio: "books mentioned in the episode",
          autor: "mentions of the author on this podcast",
          pessoa: "mentions by this person on this podcast",
          periodo: "books mentioned on this podcast in the period",
        }
      : {
          livro: "episódios deste podcast que citaram o livro",
          episodio: "livros citados no episódio",
          autor: "citações do autor neste podcast",
          pessoa: "citações da pessoa neste podcast",
          periodo: "livros citados neste podcast no período",
        },

    // ------------------------------------------------------------ o livro
    verAutor: en ? "See this author's books on the graph" : "Ver os livros deste autor na teia",
    /** "1º" / "#1": o lugar entre os mais citados. */
    lugar: (v: number) => (en ? `#${n(v)}` : `${n(v)}º`),
    deMaisCitados: (total: number) => (en ? `of ${n(total)} most-mentioned books` : `de ${n(total)} livros mais citados`),
    empatado: (v: number) => (en ? `, tied with ${n(v)} ${v === 1 ? "other" : "others"}` : `, empatado com ${n(v)}`),
    contamDeFora: (v: number) =>
      en ? ` (counting the ${n(v)} outside the author's own podcast)` : ` (contam os ${n(v)} de fora do podcast do autor)`,
    lugarExplica: en
      ? "Rank among the books on the graph, by the number of episodes that mentioned it. An author's mentions on their own podcast don't count."
      : "Lugar entre os livros da teia, pelo número de episódios em que foi citado. Citação do autor no próprio podcast não conta.",
    foraDoRanking: en
      ? "Unranked: only mentioned on the author's own podcast"
      : "Fora do ranking: só foi citado no podcast do próprio autor",
    naTeia: (o: string) => (en ? `${o} on the Podlibris graph` : `${o} na teia do Podlibris`),
    comprar: en ? "Buy on Amazon" : "Comprar na Amazon",
    /** A Amazon dos EUA exige o aviso perto do link; no site em português ele está no rodapé. */
    afiliado: en ? "As an Amazon Associate, Podlibris earns from qualifying purchases." : null,
    /** Só em português: a página do livro ainda não tem versão em inglês. */
    abrirLivro: en ? null : "Abrir a página do livro",
    buscandoFalas: en ? "Loading quotes…" : "Buscando as falas…",
    ouvir: en ? "Listen" : "Ouvir",
    citadosJunto: en ? "Mentioned in the same conversations" : "Citados nas mesmas conversas",
    outrasCitacoes: en ? "Other mentions" : "Outras citações",
    oQueDisseram: en ? "What they said" : "O que disseram",
    verCitacoesDoLivro: (v: number) =>
      en ? `See all ${n(v)} mentions on the book page (in Portuguese)` : `Ver as ${n(v)} citações na página do livro`,

    // ------------------------------------------------------------ o episódio
    verPessoa: en ? "See what this person mentioned on the graph" : "Ver o que esta pessoa citou na teia",
    abrirEpisodio: en ? "Watch on YouTube" : "Abrir a página do episódio",

    // ------------------------------------------------------------ autor e pessoa
    autorResumo: (v: number) => (en ? ` on the graph, with ${citacoes(v)} combined.` : ` na teia, com ${citacoes(v)} somadas.`),
    livrosDe: (nome: string) => (en ? `${nome}'s books on the Podlibris graph` : `Os livros de ${nome} na teia do Podlibris`),
    buscarAutor: en ? "Find on Amazon" : "Buscar no site",
    osLivros: en ? "Books" : "Os livros",
    citou: en ? "Mentioned" : "Citou",
    em: en ? "in" : "em",
    naoCitou: en ? "Mentioned no books in the episodes on the graph." : "Não citou livro nos episódios da teia.",
    participou: (v: number) => (en ? ` Guest on ${eps(v)}.` : ` Participou de ${eps(v)} como convidado.`),
    teiaDe: (nome: string) => (en ? `${nome}'s graph on Podlibris` : `A teia de ${nome} no Podlibris`),
    /** Só em português: a página de pessoa ainda não tem versão em inglês. */
    abrirPessoa: (primeiroNome: string) => (en ? null : `Abrir a página de ${primeiroNome}`),
    oQueCitou: en ? "What they mentioned" : "O que citou",
    verCitacoesDaPessoa: (v: number, nome: string) =>
      en ? `See all ${n(v)} mentions on ${nome}'s page (in Portuguese)` : `Ver as ${n(v)} citações na página de ${nome}`,
    epsParticipou: en ? "Episodes as a guest" : "Episódios de que participou",

    // ------------------------------------------------------------ o caminho
    caminho: en ? "Path" : "Caminho",
    caminhoDica: en ? "The shortest path between two books" : "O caminho mais curto entre dois livros",
    deA: (a: string, b: string) => (en ? `From ${a} to ${b}` : `De ${a} a ${b}`),
    semCaminho: en
      ? "No path: the two sit on separate islands of the graph. No chain of episodes links one to the other."
      : "Não há caminho: os dois estão em ilhas separadas da teia. Nenhuma sequência de episódios liga um ao outro.",
    mesmoLivro: en ? "It's the same book." : "É o mesmo livro.",
    mesmoEpisodio: en ? "They were mentioned in the same episode." : "Foram citados no mesmo episódio.",
    saltos: (v: number) =>
      en
        ? `${v} episodes apart: each episode below mentions the book above it and the one below.`
        : `${v} episódios de distância: cada episódio abaixo cita o livro de cima e o de baixo.`,
    inverter: en ? "Reverse the path" : "Inverter o caminho",
    caminhoPergunta: en ? "Which episodes link two books?" : "Que episódios ligam dois livros?",
    caminhoPrimeiro: en
      ? "Pick the first: tap it, search, or grab one from here."
      : "Escolha o primeiro: toque nele, busque ou pegue um daqui.",
    caminhoDe: en ? "From" : "De",
    caminhoAte: en ? "to…" : "até…",
    caminhoSegundo: en ? "tap another book, search, or grab one from here." : "toque em outro livro, busque ou pegue um daqui.",
    sairDoCaminho: en ? "Leave path mode" : "Sair do caminho",

    // ------------------------------------------------------------ o período
    periodo: en ? "Timeline" : "Período",
    periodoRotulo: en ? "Period" : "Período",
    periodoDica: en
      ? "Only what was mentioned in a date range, or the graph growing year by year"
      : "Só o que foi citado num período, ou a teia crescendo ano a ano",
    atalhos: en
      ? [{ dias: 7, nome: "7 days" }, { dias: 30, nome: "30 days" }, { dias: 365, nome: "12 months" }]
      : [{ dias: 7, nome: "7 dias" }, { dias: 30, nome: "30 dias" }, { dias: 365, nome: "12 meses" }],
    tudo: en ? "All" : "Tudo",
    pausar: en ? "Pause" : "Pausar",
    verCrescer: en ? "Watch the graph grow from the start" : "Ver a teia crescer desde o começo",
    de: en ? "from" : "de",
    ate: en ? "to" : "até",
    fecharPeriodo: en ? "Close the timeline" : "Fechar o período",
    teiaInteira: en
      ? "The whole graph. Pick a date range or press play to watch it grow."
      : "A teia inteira. Escolha um período ou aperte o play pra vê-la crescer.",
    nenhumEpisodio: en ? "No episodes released in that period." : "Nenhum episódio lançado nesse período.",
    esconderLista: en ? "Hide the list" : "Esconder a lista",
    verLista: en ? "Show the list" : "Ver a lista",
    ultimosDias: (dias: number) =>
      dias === 365
        ? en ? "in the last 12 months" : "nos últimos 12 meses"
        : en ? `in the last ${dias} days` : `nos últimos ${dias} dias`,
    entreDatas: (de: string | null, ate: string | null) =>
      de ? (en ? `from ${de} to ${ate}` : `de ${de} a ${ate}`) : en ? `through ${ate}` : `até ${ate}`,
    emEpsLancados: (v: number) =>
      en
        ? `Across ${plural(v, "episode", "episodes")} released in the period.`
        : `Em ${plural(v, "episódio lançado", "episódios lançados")} no período.`,
    epsNoPeriodo: (v: number) => (en ? ` · ${v} episodes in the period` : ` · ${v} episódios no período`),
    eMais: (v: number) => (en ? `And ${n(v)} more on the graph.` : `E mais ${n(v)} na teia.`),

    // ------------------------------------------------------------ o passeio
    passeio: en ? "Tour" : "Passeio",
    passeioDica: en ? "A guided tour of the graph's highlights" : "Um passeio guiado pelos destaques da teia",
    passoDe: (a: number, b: number) => (en ? `${a} of ${b}` : `${a} de ${b}`),
    abrir: en ? "Open" : "Abrir",
    sair: en ? "Exit" : "Sair",
    proximo: en ? "Next →" : "Próximo →",
    explorar: en ? "Explore" : "Explorar",
    passos: {
      abertura: (c: number, p: number) =>
        en
          ? `Every dot is a book or an episode. Every thread is a mention: ${n(c)} in all, across ${p} podcasts.`
          : `Cada ponto é um livro ou um episódio. Cada fio, uma citação: ${n(c)} ao todo, em ${p} podcasts.`,
      livro: (titulo: string, e: number, p: number) =>
        en
          ? `The most-mentioned book: ${titulo}, in ${e} episodes across ${p} podcasts.`
          : `O livro mais citado: ${titulo}, em ${e} episódios de ${p} podcasts.`,
      autor: (nome: string, l: number, c: number) =>
        en
          ? `The most-mentioned author: ${nome}, with ${livros(l)} on the graph and ${n(c)} mentions.`
          : `O autor mais citado: ${nome}, com ${livros(l)} na teia e ${n(c)} citações.`,
      podcast: (nome: string, l: number, e: number) =>
        en
          ? `Each color is a podcast. The one that mentions the most books is ${nome}: ${n(l)} books across ${n(e)} episodes.`
          : `Cada cor é um podcast. O que mais cita é o ${nome}: ${n(l)} livros em ${n(e)} episódios.`,
      // o Os Sócios não está na teia em inglês: esta parada só existe em português
      socios: (l: number, e: number) => `E esta nuvem é o Os Sócios: ${n(l)} livros em ${n(e)} episódios.`,
      sociosPreferido: (titulo: string, e: number) => ` O mais citado por lá: ${titulo}, em ${e} episódios.`,
      episodio: (titulo: string, l: number) =>
        en
          ? `The episode with the most books: ${titulo}, with ${l} in a single conversation.`
          : `O episódio com mais livros: ${titulo}, com ${l} numa conversa só.`,
      ponte: (titulo: string, a: number, b: number) =>
        en
          ? `The gold dots are bridges: books mentioned on more than one podcast. The biggest is ${titulo}, which shows up on ${a} of the ${b}.`
          : `Os pontos dourados são pontes: livros citados em mais de um podcast. A maior é ${titulo}, que aparece em ${a} dos ${b}.`,
      convidado: (nome: string, l: number, e: number) =>
        en
          ? `The guest who mentioned the most books: ${nome}, with ${l} books across ${e} episodes.`
          : `O convidado que mais citou: ${nome}, com ${l} livros em ${e} episódios.`,
      fim: en
        ? "Over to you: zoom in, tap a dot, or search for a book, an author or a person."
        : "Agora é com você: aproxime, toque num ponto ou busque um livro, um autor ou uma pessoa.",
    },

    // ------------------------------------------------------------ os números em volta (tela larga)
    paineis: {
      mostrar: en ? "Show the stats" : "Mostrar os números",
      esconder: en ? "Hide the stats" : "Esconder os números",
      maisCitados: en ? "Most mentioned" : "Mais citados",
      abas: en ? { l: "Books", a: "Authors", p: "People" } : { l: "Livros", a: "Autores", p: "Pessoas" },
      /** O que o número de cada linha conta. */
      medida: en
        ? {
            l: "Episodes that mentioned it, outside the author's own podcast",
            a: "Mentions of their books, combined",
            p: "Different books they mentioned",
          }
        : {
            l: "Episódios que citaram, fora do podcast do autor",
            a: "Citações dos livros, somadas",
            p: "Livros diferentes que a pessoa citou",
          },
      em: (podcast: string) => (en ? `on ${podcast}` : `em ${podcast}`),
      nasPontes: en ? "only books on more than one podcast" : "só livros em mais de um podcast",
      vazio: en ? "Nothing here." : "Nada por aqui.",
      /** Citações em que a extração não soube dizer quem falou (`quem_citou` nulo). */
      semQuemCitou: (v: number) =>
        en
          ? `+ ${n(v)} ${v === 1 ? "mention" : "mentions"} where the transcript doesn't make clear who was speaking`
          : `+ ${n(v)} ${v === 1 ? "citação" : "citações"} em que a transcrição não deixa claro quem falou`,
      livros: en ? "books" : "livros",
      episodios: en ? "episodes" : "episódios",
      citacoes: en ? "mentions" : "citações",
      porAno: en ? "Mentions by year" : "Citações por ano",
      porAnoDica: en ? "Tap a year to see only that year" : "Toque num ano pra ver só ele",
      /** O bloco dos livros recém-chegados: a semana, ou o mês quando a semana está vazia. */
      chegou: (dias: number) =>
        dias === 7 ? (en ? "New this week" : "Chegou esta semana") : en ? "New this month" : "Chegou este mês",
      chegouResumo: (l: number, e: number) => (en ? `${livros(l)} in ${eps(e)}` : `${livros(l)} em ${eps(e)}`),
      ultimoEpisodio: (data: string | null) => (en ? `Latest episode: ${data}` : `Último episódio: ${data}`),
      verTodos: en ? "See all" : "Ver todos",
      citadoPor: (quem: string) => (en ? `Mentioned by ${quem}` : `Citado por ${quem}`),
      /** O livro apareceu em mais episódios do período além do que o balão mostra. */
      eMaisEpisodios: (v: number) =>
        en ? `and ${v} more ${v === 1 ? "episode" : "episodes"}` : `e mais ${v} ${v === 1 ? "episódio" : "episódios"}`,
      doAno: (ano: number, c: number, e: number) =>
        en ? `${ano}: ${n(c)} mentions in ${n(e)} episodes` : `${ano}: ${n(c)} citações em ${n(e)} episódios`,
    },

    // ------------------------------------------------------------ título e cartão de compartilhar
    pagina: {
      rotulo: en ? "The graph" : "A teia",
      titulo: en ? "The graph: every book and episode, connected" : "A teia: todos os livros e episódios, ligados",
      descricao: (l: number, e: number, p: number, c: number) =>
        en
          ? `${n(l)} books and ${n(e)} episodes from ${p} podcasts, linked by ${n(c)} mentions. Tap a dot to see the quote and the exact minute.`
          : `${n(l)} livros e ${n(e)} episódios de ${p} podcasts, ligados por ${n(c)} citações. Toque num ponto pra ver a fala e o minuto.`,
      chamada: (l: number, e: number) =>
        en ? `${n(l)} books and ${n(e)} episodes, connected.` : `${n(l)} livros e ${n(e)} episódios, ligados.`,
      linha: en ? "Every thread is a mention, with the quote and the minute." : "Cada fio é uma citação, com a fala e o minuto.",
      alt: en
        ? "The Podlibris graph: books and podcast episodes linked by mentions"
        : "A teia do Podlibris: livros e episódios ligados por citações",
      altDoPonto: en ? "A dot on the Podlibris graph, with its threads" : "Um ponto da teia do Podlibris, com seus fios",
      /** O título da aba de um ponto. */
      doPonto: (tipo: "livro" | "episodio" | "pessoa", titulo: string) =>
        tipo === "pessoa"
          ? en ? `${titulo}'s graph` : `A teia de ${titulo}`
          : en ? `${titulo}, on the graph` : `${titulo}, na teia`,
      descricaoDoPonto: (linha: string) =>
        en
          ? `${linha} See the threads on the Podlibris graph, with the quote and the minute of every mention.`
          : `${linha} Veja os fios na teia do Podlibris, com a fala e o minuto de cada citação.`,
      /** A faixa dourada no alto do cartão. */
      rotuloDoPonto: (tipo: "livro" | "episodio" | "pessoa") =>
        tipo === "pessoa" ? (en ? "The graph of" : "A teia de") : en ? "On the graph" : "Na teia",
      linhaLivro: (e: number, p: number) =>
        en
          ? `Mentioned in ${eps(e)}` + (p > 1 ? `, across ${p} podcasts.` : ".")
          : `Citado em ${eps(e)}` + (p > 1 ? `, em ${p} podcasts.` : "."),
      linhaEpisodio: (l: number, podcast: string) =>
        en ? `${livrosCitados(l)} on ${podcast}.` : `${livrosCitados(l)} em ${podcast}.`,
      linhaPessoa: (l: number, e: number) =>
        en ? `${livrosCitados(l)} in ${eps(e)}.` : `${livrosCitados(l)} em ${eps(e)}.`,
      linhaConvidado: en ? "A guest on the podcasts on the graph." : "Convidado dos podcasts da teia.",
    },
  };
}

export type TextosTeia = ReturnType<typeof monta>;

const TEXTOS: Record<IdiomaTeia, TextosTeia> = { pt: monta("pt"), en: monta("en") };

export function textosTeia(idioma: IdiomaTeia = "pt"): TextosTeia {
  return TEXTOS[idioma];
}

/** O tipo de ponto que o endereço nomeia ("book" → "livro"); null se não é nenhum. */
export function tipoDaRota(t: TextosTeia, nome: string): "livro" | "episodio" | "pessoa" | null {
  if (nome === t.rota.livro) return "livro";
  if (nome === t.rota.episodio) return "episodio";
  if (nome === t.rota.pessoa) return "pessoa";
  return null;
}
