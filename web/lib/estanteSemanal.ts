/**
 * A estante unificada da home: todos os livros de todos os podcasts, semana a
 * semana pela data de lançamento do episódio, ou num período só (último mês,
 * último ano, sempre) ordenados por citações.
 *
 * Este arquivo é só conta, sem servidor: a página monta o acervo
 * (lib/acervoSemanal) e o navegador refaz os filtros com as mesmas funções.
 * O acervo inteiro (~900 KB, ~300 KB comprimido) mora em /estante.json, que é
 * gerado no build e só é baixado quando a pessoa sai das semanas recentes.
 */

export interface PodcastDaEstante {
  nome: string;
  /** Nome que cabe num botão de filtro. */
  curto: string;
  slug: string;
  cor: string;
  /** Em português: vem na frente dentro da semana. */
  pt: boolean;
}

/**
 * [slug (ou id, se ainda não tem), título, autor, capa encurtada, citações].
 * As citações vão achatadas, aos pares: [podcast, dia, podcast, dia, …], com
 * o podcast como posição em `podcasts` e o dia contado desde 01/01/1970.
 * Formato compacto porque o acervo inteiro viaja pro navegador.
 */
export type LivroCompacto = [string, string, string | null, string | null, number[]];

export interface AcervoSemanal {
  podcasts: PodcastDaEstante[];
  livros: LivroCompacto[];
  /** Primeiro dia que o acervo cobre; 0 quando está inteiro. */
  desde: number;
}

const DIA_MS = 86_400_000;

/** "2026-11-23" → dias desde 01/01/1970 (sem fuso: a data é do lançamento). */
export function diaDe(data: string) {
  return Math.round(Date.parse(`${data.slice(0, 10)}T00:00:00Z`) / DIA_MS);
}

/** A segunda-feira da semana do dia (01/01/1970 foi quinta). */
export function semanaDe(dia: number) {
  return dia - ((dia + 3) % 7);
}

export function hojeEmDias() {
  // meio-dia em Brasília, pra virada do dia não depender do fuso de quem abre
  return Math.floor((Date.now() - 3 * 3_600_000) / DIA_MS);
}

// ------------------------------------------------------------------ capas
// As URLs do Google Books e do Open Library repetem quase tudo; encurtadas,
// o acervo cai uns 30%.
const GOOGLE = /^https:\/\/books\.google\.com\/books\/content\?id=([\w-]+)&printsec=frontcover&img=1&zoom=1&source=gbs_api$/;
const OPEN_LIBRARY = /^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-M\.jpg$/;

export function encurtaCapa(url: string | null): string | null {
  if (!url) return null;
  const g = GOOGLE.exec(url);
  if (g) return `g:${g[1]}`;
  const o = OPEN_LIBRARY.exec(url);
  if (o) return `o:${o[1]}`;
  return url;
}

export function capaDe(curta: string | null): string | null {
  if (!curta) return null;
  if (curta.startsWith("g:"))
    return `https://books.google.com/books/content?id=${curta.slice(2)}&printsec=frontcover&img=1&zoom=1&source=gbs_api`;
  if (curta.startsWith("o:")) return `https://covers.openlibrary.org/b/id/${curta.slice(2)}-M.jpg`;
  return curta;
}

// ------------------------------------------------------------------ contas

/** Um livro dentro de uma semana ou de um período. */
export interface LivroNaEstante {
  /** Posição em `acervo.livros`. */
  i: number;
  /** Os podcasts que o citaram no recorte, na ordem das cores. */
  pods: number[];
  /** Quantas citações no recorte. */
  n: number;
}

export interface Semana {
  inicio: number;
  livros: LivroNaEstante[];
}

/** Só as citações a partir de um dia: o pedaço que vai embutido na home. */
export function recorte(acervo: AcervoSemanal, desde: number): AcervoSemanal {
  const livros: LivroCompacto[] = [];
  for (const l of acervo.livros) {
    const cit: number[] = [];
    for (let k = 0; k < l[4].length; k += 2) if (l[4][k + 1] >= desde) cit.push(l[4][k], l[4][k + 1]);
    if (cit.length) livros.push([l[0], l[1], l[2], l[3], cit]);
  }
  return { podcasts: acervo.podcasts, livros, desde };
}

/** O livro em português vem na frente: o Os Sócios primeiro, depois o resto
 *  em português, depois os em inglês; no empate, o mais citado. */
function ordena(acervo: AcervoSemanal, porCitacoes: boolean) {
  const prioridade = (l: LivroNaEstante) => {
    let p = 99;
    for (const k of l.pods) if (acervo.podcasts[k]?.pt) p = Math.min(p, k);
    return p;
  };
  return (a: LivroNaEstante, b: LivroNaEstante) =>
    (porCitacoes ? 0 : prioridade(a) - prioridade(b)) ||
    b.n - a.n ||
    b.pods.length - a.pods.length ||
    Number(Boolean(acervo.livros[b.i][3])) - Number(Boolean(acervo.livros[a.i][3])) ||
    acervo.livros[a.i][1].localeCompare(acervo.livros[b.i][1]);
}

/**
 * Os livros agrupados por semana, da mais recente pra trás. `ativos` vazio
 * quer dizer todos os podcasts.
 */
export function semanas(acervo: AcervoSemanal, ativos: ReadonlySet<number>): Semana[] {
  const porSemana = new Map<number, Map<number, LivroNaEstante>>();
  acervo.livros.forEach((l, i) => {
    const cit = l[4];
    for (let k = 0; k < cit.length; k += 2) {
      const pod = cit[k];
      if (ativos.size && !ativos.has(pod)) continue;
      const s = semanaDe(cit[k + 1]);
      let livros = porSemana.get(s);
      if (!livros) porSemana.set(s, (livros = new Map()));
      let item = livros.get(i);
      if (!item) livros.set(i, (item = { i, pods: [], n: 0 }));
      item.n++;
      if (!item.pods.includes(pod)) item.pods.push(pod);
    }
  });
  const ordem = ordena(acervo, false);
  return [...porSemana.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([inicio, livros]) => ({
      inicio,
      livros: [...livros.values()].map((l) => ({ ...l, pods: l.pods.sort((x, y) => x - y) })).sort(ordem),
    }));
}

/** Os livros citados a partir de um dia, do mais citado pro menos. */
export function periodo(acervo: AcervoSemanal, ativos: ReadonlySet<number>, desde: number): LivroNaEstante[] {
  const r: LivroNaEstante[] = [];
  acervo.livros.forEach((l, i) => {
    const cit = l[4];
    let item: LivroNaEstante | null = null;
    for (let k = 0; k < cit.length; k += 2) {
      const pod = cit[k];
      if (cit[k + 1] < desde || (ativos.size && !ativos.has(pod))) continue;
      item ??= { i, pods: [], n: 0 };
      item.n++;
      if (!item.pods.includes(pod)) item.pods.push(pod);
    }
    if (item) r.push({ ...item, pods: item.pods.sort((x, y) => x - y) });
  });
  return r.sort(ordena(acervo, true));
}

// ------------------------------------------------------------------ datas
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function partes(dia: number) {
  const d = new Date(dia * DIA_MS);
  return { dia: d.getUTCDate(), mes: d.getUTCMonth(), ano: d.getUTCFullYear() };
}

/** "23 a 29 de nov", "30 de nov a 6 de dez"; com o ano quando não é o de `anoAtual`. */
export function rotuloSemana(inicio: number, anoAtual: number) {
  const a = partes(inicio);
  const b = partes(inicio + 6);
  const ano = b.ano !== anoAtual ? ` de ${b.ano}` : "";
  if (a.mes === b.mes) return `${a.dia} a ${b.dia} de ${MESES[b.mes]}${ano}`;
  const anoA = a.ano !== b.ano ? ` de ${a.ano}` : "";
  return `${a.dia} de ${MESES[a.mes]}${anoA} a ${b.dia} de ${MESES[b.mes]}${ano}`;
}

export function anoDe(dia: number) {
  return partes(dia).ano;
}
