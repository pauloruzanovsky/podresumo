/**
 * A teia (/teia): monta o grafo de livros e episódios a partir do retrato do
 * banco, calcula a posição de cada ponto (ForceAtlas2) e grava tudo como
 * arquivo estático. O navegador só desenha: 10 mil pontos se arrumando no
 * celular de quem abre levaria uns 20 s e esquentaria o aparelho.
 *
 * Roda depois de scripts/retrato.mjs, antes do `next build`/`next dev`.
 *
 *   public/teia/grafo.json        pontos, fios e textos (a página /teia baixa)
 *   public/teia/falas/<n>.json    a fala e quem citou, por livro (sob demanda)
 *   public/teia/previa.json       posições, cores e as capas do topo (a chamada da home)
 *   retrato/teia-meta.json        números e podcasts (página, home e cartão)
 *   retrato/teia-previa.json      a mesma prévia, pro cartão de WhatsApp
 *   retrato/teia-grafo.json       o grafo de novo, pros cartões de um ponto só
 *
 * Tudo isso sai duas vezes: a teia do site e a versão em inglês (/en/graph),
 * que só tem os podcasts em inglês, com desenho próprio, títulos em inglês e
 * endereço de livro tirado do título em inglês. A segunda vai pra
 * public/teia/en/ e retrato/teia-en-*.json.
 *
 * Um ponto por livro (tipo "livro", com citação em podcast visível) e um por
 * episódio que citou algum; um fio por citação. Cor por podcast; livro citado
 * em 2 podcasts ou mais é "ponte" e fica dourado. O tamanho do livro conta só
 * citação de fora da casa (lib/casa.mjs), como os rankings do site.
 *
 * O layout leva uns 30 s. Se o retrato e este script não mudaram desde a
 * última vez (assinatura em retrato/teia-meta.json), não refaz nada.
 *
 *   node scripts/teia.mjs            # só se algo mudou
 *   node scripts/teia.mjs --forcar   # refaz de qualquer jeito
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { PODCASTS_EM_INGLES, PODCASTS_OCULTOS, livroDaCasa } from "../lib/casa.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const RETRATO = join(RAIZ, "retrato", "dados.json");
const PUBLICO = join(RAIZ, "public", "teia");
const META = join(RAIZ, "retrato", "teia-meta.json");
/** Capas da edição em inglês, por slug do livro (scripts/capas-en.mjs grava, à mão). */
const CAPAS_EN = join(RAIZ, "scripts", "capas-en.json");

/**
 * As duas teias. `chave` entra no nome dos arquivos; a em inglês fica só com
 * os podcasts de `PODCASTS_EM_INGLES`.
 */
const VARIANTES = [
  { chave: "", ingles: false },
  { chave: "en", ingles: true },
];

/** Em quantos arquivos as falas se dividem (livro i fica em i % FATIAS). */
const FATIAS = 64;
const ITERACOES = 400;
/** Lado do quadro em que as posições são gravadas (inteiros). */
const QUADRO = 10000;
const QUADRO_PREVIA = 1000;
/** Quantas capas vão na prévia (a chamada da home desenha as primeiras). */
const CAPAS_DA_PREVIA = 90;

/**
 * Cor de cada podcast, por parentesco: finanças do Brasil em verde, mente e
 * corpo em azul, negócios e biografia em rosa. O ouro é das pontes, por isso
 * nenhum podcast usa laranja ou amarelo. A ordem é a do círculo inicial:
 * vizinho de cor nasce vizinho de lugar.
 */
const CORES = {
  "Os Sócios Podcast": "#3ddc97",
  "Market Makers": "#b4e33d",
  Founders: "#e879f9",
  "The Tim Ferriss Show": "#ff6f91",
  "The Knowledge Project": "#a58bff",
  "Modern Wisdom": "#5aa9ff",
  "Huberman Lab": "#29d3e6",
};
const COR_RESERVA = ["#7dd3c8", "#c4b5fd", "#fda4af", "#93c5fd"];

function slug(texto) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Sorteio com semente: o mesmo banco dá a mesma teia. */
function sorteio(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Capa em poucos caracteres: são 4 mil endereços quase iguais. */
function capaCurta(url) {
  if (!url) return 0;
  let m = url.match(/^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[ML]\.jpg$/);
  if (m) return `o${m[1]}`;
  m = url.match(/^https:\/\/covers\.openlibrary\.org\/b\/isbn\/(\w+)-[ML]\.jpg$/);
  if (m) return `i${m[1]}`;
  m = url.match(/^https:\/\/books\.google\.com\/books\/content\?id=([\w-]+)&printsec=frontcover&img=1&zoom=1&source=gbs_api$/);
  if (m) return `g${m[1]}`;
  return url;
}

// ------------------------------------------------------------ em inglês

/**
 * O título em inglês de um livro. O pipeline (flows/titulos_alt) guarda o
 * inglês em `titulo_original` quando o livro passou a usar o título da edição
 * brasileira; nos fundidos à mão ele fica solto em `titulo_alt`, sem dizer a
 * língua, e aí a escolha é pelas palavras: título com cara de português troca
 * pelo alternativo com cara de inglês. Os poucos sem alternativa que aparecem
 * mais de uma vez estão em TITULOS_EM_INGLES.
 */
const PALAVRAS_PT = new Set(
  "o os um uma de da do dos das e em na nos nas para por que com como sem sobre é não seu sua meu minha ao às à ou mais quem".split(" ")
);
const PALAVRAS_EN = new Set(
  "the of and to in on for with how why what your you my is an at from by not or who when are it be we our this that".split(" ")
);
function parecePortugues(titulo) {
  let pt = /[ãõçáéíóúâêôà]/i.test(titulo) ? 2 : 0;
  let en = 0;
  for (const palavra of titulo.toLowerCase().split(/[^a-zà-ú']+/)) {
    if (PALAVRAS_PT.has(palavra)) pt += 1;
    if (PALAVRAS_EN.has(palavra)) en += 1;
  }
  return pt > en;
}
const TITULOS_EM_INGLES = {
  Alcorão: "The Quran",
  Gênesis: "Genesis",
  Torá: "The Torah",
  Êxodo: "Exodus",
  Deuteronômio: "Deuteronomy",
  Isaías: "Isaiah",
  "Evangelho de João": "Gospel of John",
  "Evangelho de Tomé": "Gospel of Thomas",
  "Cânone Páli": "Pāli Canon",
  "Júlio César": "Julius Caesar",
  "Alegoria da Caverna": "Allegory of the Cave",
  "Arquipélago Gulag": "The Gulag Archipelago",
  "O Corcunda de Notre-Dame": "The Hunchback of Notre-Dame",
  "A Lebre e a Tartaruga": "The Tortoise and the Hare",
  "Fábulas de Esopo": "Aesop's Fables",
  "Matéria Médica": "De Materia Medica",
  "O que é a Vida?": "What Is Life?",
  "Doutrina das Cores": "Theory of Colours",
  "Deus, um Delírio": "The God Delusion",
  "A Vontade de Poder": "The Will to Power",
  "A Mandrágora": "The Mandrake",
  "A Ética Protestante e o Espírito do Capitalismo": "The Protestant Ethic and the Spirit of Capitalism",
  "Das Revoluções das Esferas Celestes": "On the Revolutions of the Heavenly Spheres",
  // sem palavra que denuncie a língua: o alternativo existe, mas não dá pra saber qual é qual
  "A Psicologia Financeira": "The Psychology of Money",
  "Quatro Mil Semanas": "Four Thousand Weeks",
  "A Odisseia": "The Odyssey",
  "A Grande Aposta": "The Big Short",
  Ulisses: "Ulysses",
  Eclesiastes: "Ecclesiastes",
  Tribos: "Tribes",
  "A Mente Moralista": "The Righteous Mind",
  Talmude: "Talmud",
  "A Estrada": "The Road",
  Posicionamento: "Positioning",
  Discursos: "Discourses",
  "Ricardo III": "Richard III",
  Utilitarismo: "Utilitarianism",
  "Paz a Cada Passo": "Peace Is Every Step",
  "A Floresta Sombria": "The Dark Forest",
  Ortodoxia: "Orthodoxy",
  "No Limite": "On the Edge",
  "No Ar Rarefeito": "Into Thin Air",
  Colapso: "Collapse",
  Infiel: "Infidel",
};
function tituloEmIngles(l) {
  if (l.titulo_original) return l.titulo_original;
  if (TITULOS_EM_INGLES[l.titulo]) return TITULOS_EM_INGLES[l.titulo];
  if (!parecePortugues(l.titulo)) return l.titulo;
  const alternativo = (l.titulo_alt ?? []).find(
    (t) => !parecePortugues(t) && t.toLowerCase() !== l.titulo.toLowerCase()
  );
  return alternativo ?? l.titulo;
}

/**
 * Autor com o nome que se usa em inglês: flows/normalize_pessoas unifica na
 * grafia brasileira (Platão, Sêneca), e "Fulano e Beltrano" vira "and".
 */
const AUTORES_EM_INGLES = {
  Sêneca: "Seneca",
  "Marco Aurélio": "Marcus Aurelius",
  Platão: "Plato",
  Aristóteles: "Aristotle",
  Homero: "Homer",
  Epicteto: "Epictetus",
  Esopo: "Aesop",
  Plutarco: "Plutarch",
  Tucídides: "Thucydides",
  Euclides: "Euclid",
  Virgílio: "Virgil",
  "Tito Lívio": "Livy",
  Aristófanes: "Aristophanes",
  Boécio: "Boethius",
  Dioscórides: "Dioscorides",
  "Júlio César": "Julius Caesar",
  Salomão: "Solomon",
  "Paulo de Tarso": "Paul the Apostle",
  "Santo Agostinho": "Augustine of Hippo",
  "Tomás de Aquino": "Thomas Aquinas",
  "Anselmo de Cantuária": "Anselm of Canterbury",
  "Erasmo de Roterdã": "Erasmus",
  "Procópio de Cesareia": "Procopius",
  "Nicolau Maquiavel": "Niccolò Machiavelli",
  "Nicolau Copérnico": "Nicolaus Copernicus",
  "Liev Tolstói": "Leo Tolstoy",
  "Fiódor Dostoiévski": "Fyodor Dostoevsky",
  "Aleksandr Soljenítsin": "Aleksandr Solzhenitsyn",
  "Irmãos Grimm": "Brothers Grimm",
};
function autorEmIngles(autor) {
  if (!autor) return autor;
  return AUTORES_EM_INGLES[autor] ?? autor.replace(/ e /g, " and ");
}

const corta = (texto, max) =>
  texto.length > max ? texto.slice(0, max - 1).trimEnd() + "…" : texto;

function main() {
  if (!existsSync(RETRATO)) throw new Error("falta retrato/dados.json (rode scripts/retrato.mjs)");
  const d = JSON.parse(readFileSync(RETRATO, "utf8"));

  const assinatura = createHash("sha256")
    .update(d.versao ?? d.gerado_em ?? "")
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .update(readFileSync(join(RAIZ, "lib", "casa.mjs")))
    .update(existsSync(CAPAS_EN) ? readFileSync(CAPAS_EN) : "")
    .digest("hex")
    .slice(0, 16);
  const prontas = VARIANTES.every((v) => existsSync(join(PUBLICO, v.chave, "grafo.json")));
  if (!process.argv.includes("--forcar") && existsSync(META) && prontas) {
    if (JSON.parse(readFileSync(META, "utf8")).assinatura === assinatura) {
      console.log("  teia: retrato e script iguais aos da última vez; mantida");
      return;
    }
  }

  rmSync(PUBLICO, { recursive: true, force: true });
  for (const variante of VARIANTES) monta(d, assinatura, variante);
}

/** Uma teia inteira: grafo, layout e arquivos. */
function monta(d, assinatura, variante) {
  const inicio = Date.now();
  const publico = join(PUBLICO, variante.chave);
  const falas = join(publico, "falas");
  const retrato = (nome) => join(RAIZ, "retrato", `teia-${variante.chave ? variante.chave + "-" : ""}${nome}.json`);

  // ------------------------------------------------------------ o grafo
  const nomePodcast = new Map(d.podcasts.map((p) => [p.id, p.nome]));
  const entra = (nome) =>
    !PODCASTS_OCULTOS.includes(nome) && (!variante.ingles || PODCASTS_EM_INGLES.includes(nome));
  const episodioPorId = new Map(
    d.episodes
      .filter((e) => e.status === "done" && entra(nomePodcast.get(e.podcast_id)))
      .map((e) => [e.id, e])
  );
  const livroPorId = new Map(d.livros.filter((l) => l.tipo === "livro").map((l) => [l.id, l]));

  // uma citação por par (episódio, livro)
  const citacoes = new Map();
  for (const c of d.episode_livros) {
    if (!episodioPorId.has(c.episode_id) || !livroPorId.has(c.livro_id)) continue;
    const chave = `${c.episode_id}|${c.livro_id}`;
    if (!citacoes.has(chave)) citacoes.set(chave, c);
  }

  const ordemCor = Object.keys(CORES);
  const nomes = [...new Set([...episodioPorId.values()].map((e) => nomePodcast.get(e.podcast_id)))].sort(
    (a, b) => (ordemCor.indexOf(a) + 1 || 99) - (ordemCor.indexOf(b) + 1 || 99) || a.localeCompare(b)
  );
  const indicePodcast = new Map(nomes.map((n, i) => [n, i]));

  const eps = []; // {e, pod, livros:[]}
  const livros = []; // {l, eps:[], fora, mascara}
  const idxEp = new Map();
  const idxLivro = new Map();
  const arestas = []; // [livro, ep, minuto, quem citou]
  // Pessoas: quem citou algum livro e os convidados dos episódios. A busca da
  // teia acha por elas e acende o que cada uma citou.
  const pessoas = [];
  const idxPessoa = new Map();
  const pessoa = (nome) => {
    if (!nome) return -1;
    let k = idxPessoa.get(nome);
    if (k === undefined) {
      k = pessoas.length;
      idxPessoa.set(nome, k);
      pessoas.push(nome);
    }
    return k;
  };
  for (const c of citacoes.values()) {
    let j = idxEp.get(c.episode_id);
    if (j === undefined) {
      const e = episodioPorId.get(c.episode_id);
      j = eps.length;
      idxEp.set(c.episode_id, j);
      eps.push({ e, pod: indicePodcast.get(nomePodcast.get(e.podcast_id)), livros: [] });
    }
    let i = idxLivro.get(c.livro_id);
    if (i === undefined) {
      i = livros.length;
      idxLivro.set(c.livro_id, i);
      livros.push({ l: livroPorId.get(c.livro_id), eps: [], fora: 0, mascara: 0, casa: 0, citacoes: [] });
    }
    const livro = livros[i];
    const ep = eps[j];
    livro.eps.push(j);
    livro.mascara |= 1 << ep.pod;
    if (!livroDaCasa(livro.l.autor, nomes[ep.pod])) livro.fora += 1;
    else livro.casa |= 1 << ep.pod;
    livro.citacoes.push([j, c]);
    ep.livros.push(i);
    arestas.push([i, j, c.timestamp_seg ?? -1, pessoa(c.quem_citou)]);
  }
  const bits = (m) => {
    let n = 0;
    for (; m; m >>= 1) n += m & 1;
    return n;
  };

  // Na versão em inglês o livro aparece com o título e o autor em inglês, e o
  // endereço dele sai desse título (/en/graph/book/atomic-habits). O mais
  // citado fica com o endereço limpo; homônimo ganha o autor ou um número.
  const titulo = (livro) => (variante.ingles ? tituloEmIngles(livro.l) : livro.l.titulo);
  const autor = (livro) => (variante.ingles ? autorEmIngles(livro.l.autor) : livro.l.autor) || 0;
  const slugDoLivro = livros.map((livro) => livro.l.slug || livro.l.id);
  // a capa do banco é a da edição brasileira quando há uma: em inglês, a de capas-en.json
  const capasEn = variante.ingles && existsSync(CAPAS_EN) ? JSON.parse(readFileSync(CAPAS_EN, "utf8")) : {};
  const capa = (livro) => capasEn[livro.l.slug || livro.l.id] || capaCurta(livro.l.capa_url);
  if (variante.ingles) {
    const usados = new Set();
    const ordem = livros
      .map((_, i) => i)
      .sort((a, b) => livros[b].fora - livros[a].fora || livros[b].eps.length - livros[a].eps.length || a - b);
    for (const i of ordem) {
      // sem o apóstrofo: "mans-search-for-meaning", não "man-s-search-for-meaning"
      const base = slug(titulo(livros[i]).replace(/['’]/g, "")) || slugDoLivro[i];
      const comAutor = autor(livros[i]) ? `${base}-${slug(autor(livros[i]))}` : base;
      let s = !usados.has(base) ? base : comAutor;
      for (let n = 2; usados.has(s); n++) s = `${comAutor}-${n}`;
      usados.add(s);
      slugDoLivro[i] = s;
    }
  }

  // ------------------------------------------------------------ o layout
  // Cada podcast nasce num ponto do círculo e os livros, perto dos episódios
  // que os citaram: o ForceAtlas2 parte de nuvens já separadas e termina igual
  // toda vez.
  const acaso = sorteio(20261128);
  const RAIO = 1000;
  const centro = nomes.map((_, k) => {
    const ang = (2 * Math.PI * k) / nomes.length - Math.PI / 2;
    return [RAIO * Math.cos(ang), RAIO * Math.sin(ang)];
  });
  const g = new Graph({ type: "undirected", multi: false });
  eps.forEach((ep, j) => {
    const [cx, cy] = centro[ep.pod];
    g.addNode(`e${j}`, { x: cx + (acaso() - 0.5) * 500, y: cy + (acaso() - 0.5) * 500 });
  });
  livros.forEach((livro, i) => {
    let x = 0;
    let y = 0;
    for (const j of livro.eps) {
      x += centro[eps[j].pod][0];
      y += centro[eps[j].pod][1];
    }
    g.addNode(`l${i}`, {
      x: x / livro.eps.length + (acaso() - 0.5) * 500,
      y: y / livro.eps.length + (acaso() - 0.5) * 500,
    });
  });
  for (const [i, j] of arestas) g.addEdge(`l${i}`, `e${j}`);

  forceAtlas2.assign(g, {
    iterations: ITERACOES,
    settings: {
      ...forceAtlas2.inferSettings(g),
      barnesHutOptimize: true,
      barnesHutTheta: 0.6,
      // os pontos soltos (episódio com livros só dele) não fogem pra longe
      strongGravityMode: true,
      gravity: 0.22,
      scalingRatio: 6,
      slowDown: 8,
    },
  });

  // posições em inteiros dentro do quadro, com a proporção mantida
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  g.forEachNode((_, a) => {
    if (a.x < minX) minX = a.x;
    if (a.x > maxX) maxX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  });
  const lado = Math.max(maxX - minX, maxY - minY) || 1;
  const pos = (no, quadro) => {
    const a = g.getNodeAttributes(no);
    return [
      Math.round(((a.x - minX + (lado - (maxX - minX)) / 2) / lado) * quadro),
      Math.round(((a.y - minY + (lado - (maxY - minY)) / 2) / lado) * quadro),
    ];
  };

  // ------------------------------------------------------------ os arquivos
  // muda quando os dados ou o layout mudam: vai no endereço dos arquivos, pra
  // o navegador nunca juntar grafo novo com fala velha
  const versao = assinatura;
  const podcasts = nomes.map((nome, k) => ({
    nome,
    slug: slug(nome),
    cor: CORES[nome] ?? COR_RESERVA[k % COR_RESERVA.length],
    // a fala em português vem antes no destaque do cartão
    ingles: PODCASTS_EM_INGLES.includes(nome),
    episodios: eps.filter((e) => e.pod === k).length,
    livros: livros.filter((l) => l.mascara & (1 << k)).length,
  }));

  const grafo = {
    versao,
    quadro: QUADRO,
    fatias: FATIAS,
    podcasts,
    // [x, y, título, autor, slug, capa, episódios, citações de fora da casa, podcasts (bits)]
    // e, na versão em inglês, o slug da página do livro (que é em português)
    livros: livros.map((livro, i) => [
      ...pos(`l${i}`, QUADRO),
      titulo(livro),
      autor(livro),
      slugDoLivro[i],
      capa(livro),
      livro.eps.length,
      livro.fora,
      livro.mascara,
      ...(variante.ingles ? [livro.l.slug || livro.l.id] : []),
    ]),
    // [x, y, título, slug, id do YouTube, podcast, data, convidados (índices de pessoas)]
    eps: eps.map((ep, j) => [
      ...pos(`e${j}`, QUADRO),
      corta(ep.e.titulo ?? "", 120),
      ep.e.slug || ep.e.id,
      ep.e.id,
      ep.pod,
      ep.e.data || 0,
      (Array.isArray(ep.e.convidados) ? ep.e.convidados : []).map(pessoa).filter((k) => k >= 0),
    ]),
    // livro, episódio, minuto (em segundos; -1 sem minuto), quem citou (índice
    // de pessoas; -1 sem nome), em sequência
    fios: arestas.flat(),
    pessoas,
    // livro → os podcasts (bits) em que ele é "da casa": o ranking por podcast
    // dos painéis não conta o livro do apresentador no programa dele
    casa: Object.fromEntries(livros.flatMap((livro, i) => (livro.casa ? [[i, livro.casa]] : []))),
  };

  mkdirSync(falas, { recursive: true });
  writeFileSync(join(publico, "grafo.json"), JSON.stringify(grafo));
  // a mesma coisa pro servidor: os cartões de WhatsApp de um ponto (lib/teia.ts)
  writeFileSync(retrato("grafo"), JSON.stringify(grafo));

  // a fala de cada citação, por livro: [episódio, minuto, quem, texto, é literal?, é recomendação?]
  const fatias = Array.from({ length: FATIAS }, () => ({}));
  livros.forEach((livro, i) => {
    fatias[i % FATIAS][i] = livro.citacoes.map(([j, c]) => [
      j,
      c.timestamp_seg ?? -1,
      c.quem_citou || 0,
      corta(c.citacao_literal || c.contexto || "", 420),
      c.citacao_literal ? 1 : 0,
      c.natureza === "recomenda" ? 1 : 0,
    ]);
  });
  fatias.forEach((f, k) => writeFileSync(join(falas, `${k}.json`), JSON.stringify(f)));

  // prévia: [x, y, cor, raio×10] por ponto, episódios primeiro. Cor: índice do
  // podcast; +16 se for livro; 15 é a ponte.
  const corLivro = (livro) =>
    bits(livro.mascara) > 1 ? 15 : 16 + Math.log2(livro.mascara);
  const previa = {
    quadro: QUADRO_PREVIA,
    cores: podcasts.map((p) => p.cor),
    eps: eps.flatMap((ep, j) => [...pos(`e${j}`, QUADRO_PREVIA), ep.pod]),
    livros: livros.flatMap((livro, i) => [
      ...pos(`l${i}`, QUADRO_PREVIA),
      corLivro(livro),
      Math.round(Math.sqrt(livro.fora) * 10),
    ]),
    fios: arestas.flatMap(([i, j]) => [i, j]),
    // as capas dos livros mais citados, do maior pro menor: [livro, capa]
    capas: livros
      .map((livro, i) => ({ i, fora: livro.fora, capa: capa(livro) }))
      .filter((c) => c.capa)
      .sort((a, b) => b.fora - a.fora)
      .slice(0, CAPAS_DA_PREVIA)
      .flatMap((c) => [c.i, c.capa]),
  };
  writeFileSync(join(publico, "previa.json"), JSON.stringify(previa));
  writeFileSync(retrato("previa"), JSON.stringify(previa));

  const meta = {
    assinatura,
    versao,
    livros: livros.length,
    episodios: eps.length,
    citacoes: arestas.length,
    pontes: livros.filter((l) => bits(l.mascara) > 1).length,
    podcasts,
  };
  writeFileSync(retrato("meta"), JSON.stringify(meta));

  const kb = (JSON.stringify(grafo).length / 1024).toFixed(0);
  console.log(
    `  teia${variante.chave ? ` (${variante.chave})` : ""}: ${meta.livros} livros, ${meta.episodios} episódios, ${meta.citacoes} fios, ` +
      `${meta.pontes} pontes, grafo de ${kb} KB, em ${((Date.now() - inicio) / 1000).toFixed(0)} s`
  );
}

main();
