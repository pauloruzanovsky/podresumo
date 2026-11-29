/**
 * O que servidor e navegador compartilham da teia: cores, tipos do grafo
 * (gravado por scripts/teia.mjs) e pequenas contas. Sem `node:fs`, pra poder
 * entrar em componente de cliente.
 */

/** O ouro das pontes (livro citado em mais de um podcast). */
export const COR_PONTE = "#f5d28a";
/** O fundo da teia: o verde da marca quase apagado. A teia é sempre escura. */
export const FUNDO_TEIA = "#07110d";

export interface PodcastDaTeia {
  nome: string;
  slug: string;
  cor: string;
  /** Podcast em inglês: a fala em português vem antes no destaque. */
  ingles: boolean;
  episodios: number;
  livros: number;
}

export interface MetaTeia {
  /** Muda com os dados ou com o layout: vai no endereço dos arquivos. */
  versao: string;
  livros: number;
  episodios: number;
  citacoes: number;
  /** Livros citados em 2 podcasts ou mais. */
  pontes: number;
  podcasts: PodcastDaTeia[];
}

/**
 * x, y, título, autor, slug, capa, episódios, citações de fora da casa,
 * podcasts (bits). Na teia em inglês o título, o autor e o slug são os em
 * inglês, e há um 10º campo: o slug da página do livro, que é em português.
 */
export type LivroDaTeia = [number, number, string, string | 0, string, string | 0, number, number, number, string?];
/** x, y, título, slug, id do YouTube, podcast, data, convidados (índices de `pessoas`) */
export type EpisodioDaTeia = [number, number, string, string, string, number, string | 0, number[]];
/** episódio, minuto (s; -1 sem), quem, texto, é fala literal?, é recomendação? */
export type FalaDaTeia = [number, number, string | 0, string, 0 | 1, 0 | 1];

export interface GrafoTeia {
  versao: string;
  quadro: number;
  fatias: number;
  podcasts: PodcastDaTeia[];
  livros: LivroDaTeia[];
  eps: EpisodioDaTeia[];
  /** livro, episódio, minuto, quem citou (índice de `pessoas`; -1 sem nome) — em sequência */
  fios: number[];
  /** Quem citou algum livro e os convidados dos episódios. */
  pessoas: string[];
  /** Livro (índice) → os podcasts (bits) em que ele é do apresentador: lá a citação não conta em ranking. */
  casa?: Record<number, number>;
}

/** Quantos números cada fio ocupa em `GrafoTeia.fios`. */
export const PASSO_DO_FIO = 4;

/** Um ponto escolhido: livro ("l") ou episódio ("e") e o índice dele no grafo. */
export interface PontoTeia {
  tipo: "l" | "e";
  i: number;
}

/**
 * O que está aberto na teia: um ponto, ou um grupo de pontos — os livros de
 * um autor ("a"), o que uma pessoa citou e os episódios de que participou
 * ("p", índice em `pessoas`) ou o caminho entre dois livros ("c").
 */
export type EscolhaTeia =
  | PontoTeia
  | { tipo: "a"; nome: string }
  | { tipo: "p"; i: number }
  /** O caminho mais curto entre dois livros (índices), passando por episódios. */
  | { tipo: "c"; de: number; para: number };

export function bits(mascara: number) {
  let n = 0;
  for (; mascara; mascara >>= 1) n += mascara & 1;
  return n;
}

/** A capa volta do código curto de scripts/teia.mjs pro endereço inteiro. */
export function urlDaCapa(capa: string | 0): string | null {
  if (!capa) return null;
  if (/^o\d+$/.test(capa)) return `https://covers.openlibrary.org/b/id/${capa.slice(1)}-M.jpg`;
  if (/^i\w+$/.test(capa)) return `https://covers.openlibrary.org/b/isbn/${capa.slice(1)}-M.jpg`;
  if (/^g[\w-]+$/.test(capa))
    return `https://books.google.com/books/content?id=${capa.slice(1)}&printsec=frontcover&img=1&zoom=1&source=gbs_api`;
  return capa;
}

/** Mistura duas cores "#rrggbb": t = 0 dá a primeira, 1 a segunda. */
export function mistura(a: string, b: string, t: number) {
  const canal = (cor: string, i: number) => parseInt(cor.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(canal(a, i) + (canal(b, i) - canal(a, i)) * t)
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

/** Sem acento e em minúsculas, pra busca. */
export function semAcento(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}
