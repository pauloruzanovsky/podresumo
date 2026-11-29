import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * O que o servidor sabe da teia: os números e a prévia que scripts/teia.mjs
 * grava em retrato/ no build. O grafo inteiro (public/teia/grafo.json) é
 * arquivo estático e só o navegador baixa. Tipos e cores: lib/teiaComum.
 *
 * São duas teias: a do site e a em inglês (/en/graph), com os arquivos
 * teia-en-*.json. Toda função daqui recebe o idioma; sem ele, é a do site.
 */
import { slugify } from "@/lib/slug";
import {
  COR_PONTE,
  FUNDO_TEIA,
  PASSO_DO_FIO,
  bits,
  type GrafoTeia,
  type MetaTeia,
} from "@/lib/teiaComum";
import { textosTeia, type IdiomaTeia } from "@/lib/teiaTextos";

/** Posições e cores, sem texto. Formato em scripts/teia.mjs. */
export interface PreviaTeia {
  quadro: number;
  cores: string[];
  /** x, y, podcast — por episódio */
  eps: number[];
  /** x, y, cor, raiz das citações × 10 — por livro */
  livros: number[];
  /** livro, episódio — por fio */
  fios: number[];
  /** livro, capa (código curto de scripts/teia.mjs) — os mais citados primeiro */
  capas: (number | string)[];
}

function le<T>(nome: string, idioma: IdiomaTeia): T {
  const arquivo = `teia-${idioma === "pt" ? "" : `${idioma}-`}${nome}.json`;
  return JSON.parse(readFileSync(join(process.cwd(), "retrato", arquivo), "utf8"));
}

const metas: Partial<Record<IdiomaTeia, MetaTeia>> = {};
export function metaTeia(idioma: IdiomaTeia = "pt"): MetaTeia {
  return (metas[idioma] ??= le<MetaTeia>("meta", idioma));
}

export function previaTeia(idioma: IdiomaTeia = "pt"): PreviaTeia {
  return le<PreviaTeia>("previa", idioma);
}

/** Cor de um ponto da prévia: 15 é ponte; o resto, o podcast (livro soma 16). */
export function corDaPrevia(previa: PreviaTeia, codigo: number) {
  return codigo === 15 ? COR_PONTE : previa.cores[codigo % 16];
}

/**
 * A teia como SVG: serve ao cartão de WhatsApp (o satori recebe como imagem).
 * Os fios de cada podcast viram um caminho só, pra o arquivo não passar de 1 MB.
 */
export function svgDaTeia(
  previa: PreviaTeia,
  {
    lado,
    fundo = FUNDO_TEIA,
    grauMinimo = 1,
    opacidadeFios = 0.2,
    semFolhas = false,
  }: {
    lado: number;
    fundo?: string | null;
    /** Só desenha o fio de livro citado em pelo menos tantos episódios. */
    grauMinimo?: number;
    opacidadeFios?: number;
    /** Pula os livros citados uma vez só (5 mil pontos de 1 px). */
    semFolhas?: boolean;
  }
) {
  const k = lado / previa.quadro;
  const n = (v: number) => (v * k).toFixed(1);
  const grau = new Map<number, number>();
  if (grauMinimo > 1)
    for (let a = 0; a < previa.fios.length; a += 2)
      grau.set(previa.fios[a], (grau.get(previa.fios[a]) ?? 0) + 1);
  const fios: Record<number, string[]> = {};
  for (let a = 0; a < previa.fios.length; a += 2) {
    if (grauMinimo > 1 && (grau.get(previa.fios[a]) ?? 0) < grauMinimo) continue;
    const i = previa.fios[a] * 4;
    const j = previa.fios[a + 1] * 3;
    (fios[previa.eps[j + 2]] ??= []).push(
      `M${n(previa.livros[i])} ${n(previa.livros[i + 1])}L${n(previa.eps[j])} ${n(previa.eps[j + 1])}`
    );
  }
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">`;
  if (fundo) s += `<rect width="100%" height="100%" fill="${fundo}"/>`;
  for (const c in fios)
    s += `<path d="${fios[c].join("")}" stroke="${corDaPrevia(previa, Number(c))}" stroke-opacity="${opacidadeFios}" stroke-width="${(lado / 1800).toFixed(2)}" fill="none"/>`;
  const escala = lado / 1400;
  for (let i = 0; i < previa.livros.length; i += 4) {
    const c = previa.livros[i + 2];
    if (semFolhas && previa.livros[i + 3] <= 10) continue;
    const r = (0.9 + (previa.livros[i + 3] / 10) * 0.75) * escala;
    s += `<circle cx="${n(previa.livros[i])}" cy="${n(previa.livros[i + 1])}" r="${r.toFixed(1)}" fill="${corDaPrevia(previa, c)}" fill-opacity="${c === 15 ? 1 : 0.55}"/>`;
  }
  for (let j = 0; j < previa.eps.length; j += 3)
    s += `<circle cx="${n(previa.eps[j])}" cy="${n(previa.eps[j + 1])}" r="${(1.6 * escala).toFixed(1)}" fill="${corDaPrevia(previa, previa.eps[j + 2])}"/>`;
  return s + "</svg>";
}

// ------------------------------------------------------------ um ponto só

/**
 * Um ponto da teia visto do servidor: serve ao título e ao cartão de WhatsApp
 * de /teia/livro/<slug>, /teia/episodio/<slug> e /teia/pessoa/<slug>, os
 * endereços que o botão de compartilhar da teia manda.
 */
export type TipoDePonto = "livro" | "episodio" | "pessoa";

export interface PontoNoServidor {
  /** De qual das duas teias o ponto é. */
  idioma: IdiomaTeia;
  tipo: TipoDePonto;
  titulo: string;
  /** "Citado em 108 episódios, em 6 podcasts." */
  linha: string;
  livros: number[];
  eps: number[];
  /** [livro, episódio] de cada fio aceso. */
  fios: [number, number][];
  /** O ponto do meio (livro ou episódio); a pessoa não tem um. */
  centro: { tipo: "l" | "e"; i: number } | null;
}

const grafos: Partial<Record<IdiomaTeia, GrafoTeia>> = {};
export function grafoTeia(idioma: IdiomaTeia = "pt"): GrafoTeia {
  return (grafos[idioma] ??= le<GrafoTeia>("grafo", idioma));
}

/** `tipo` é sempre o nome daqui ("livro"), não o do endereço ("book"): ver `tipoDaRota`. */
export function pontoDaTeia(tipo: string | null, slug: string, idioma: IdiomaTeia = "pt"): PontoNoServidor | null {
  const g = grafoTeia(idioma);
  const t = textosTeia(idioma).pagina;
  const fios: [number, number][] = [];
  if (tipo === "livro") {
    // na teia em inglês o endereço em português do livro (10º campo) também vale
    const i = g.livros.findIndex((l) => l[4] === slug || l[9] === slug);
    if (i < 0) return null;
    for (let a = 0; a < g.fios.length; a += PASSO_DO_FIO) if (g.fios[a] === i) fios.push([i, g.fios[a + 1]]);
    const l = g.livros[i];
    const podcasts = bits(l[8]);
    return {
      idioma,
      tipo,
      titulo: l[2],
      linha: t.linhaLivro(l[6], podcasts),
      livros: [i],
      eps: fios.map((f) => f[1]),
      fios,
      centro: { tipo: "l", i },
    };
  }
  if (tipo === "episodio") {
    const j = g.eps.findIndex((e) => e[3] === slug);
    if (j < 0) return null;
    for (let a = 0; a < g.fios.length; a += PASSO_DO_FIO) if (g.fios[a + 1] === j) fios.push([g.fios[a], j]);
    return {
      idioma,
      tipo,
      titulo: g.eps[j][2],
      linha: t.linhaEpisodio(fios.length, g.podcasts[g.eps[j][5]].nome),
      livros: fios.map((f) => f[0]),
      eps: [j],
      fios,
      centro: { tipo: "e", i: j },
    };
  }
  if (tipo === "pessoa") {
    const quem = g.pessoas.findIndex((nome) => slugify(nome) === slug);
    if (quem < 0) return null;
    for (let a = 0; a < g.fios.length; a += PASSO_DO_FIO)
      if (g.fios[a + 3] === quem) fios.push([g.fios[a], g.fios[a + 1]]);
    const livros = [...new Set(fios.map((f) => f[0]))];
    const eps = [...new Set(fios.map((f) => f[1]))];
    return {
      idioma,
      tipo,
      titulo: g.pessoas[quem],
      linha: livros.length ? t.linhaPessoa(livros.length, eps.length) : t.linhaConvidado,
      livros,
      eps,
      fios,
      centro: null,
    };
  }
  return null;
}

/**
 * O desenho de um ponto e seus fios, enquadrado num quadrado de `lado` px.
 * Devolve também onde cada livro caiu, pra o cartão pôr as capas por cima.
 */
export function svgDoPonto(p: PontoNoServidor, lado: number) {
  const g = grafoTeia(p.idioma);
  const borda = lado * 0.13;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const mede = (x: number, y: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const i of p.livros) mede(g.livros[i][0], g.livros[i][1]);
  for (const j of p.eps) mede(g.eps[j][0], g.eps[j][1]);
  const vao = Math.max(maxX - minX, maxY - minY, 1);
  const k = (lado - borda * 2) / vao;
  const pos = (x: number, y: number): [number, number] => [
    borda + (x - minX + (vao - (maxX - minX)) / 2) * k,
    borda + (y - minY + (vao - (maxY - minY)) / 2) * k,
  ];
  const doLivro = (i: number) => pos(g.livros[i][0], g.livros[i][1]);
  const doEp = (j: number) => pos(g.eps[j][0], g.eps[j][1]);
  const n = (v: number) => v.toFixed(1);

  const porCor: Record<number, string[]> = {};
  for (const [i, j] of p.fios) {
    const [x1, y1] = doLivro(i);
    const [x2, y2] = doEp(j);
    (porCor[g.eps[j][5]] ??= []).push(`M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`);
  }
  // muitos fios: mais finos e mais apagados, senão vira uma mancha (e um PNG pesado)
  const muitos = p.fios.length > 400;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">`;
  for (const c in porCor)
    s += `<path d="${porCor[c].join("")}" stroke="${g.podcasts[Number(c)].cor}" stroke-opacity="${muitos ? 0.3 : 0.6}" stroke-width="${muitos ? 0.8 : 1.5}" fill="none"/>`;
  for (const j of p.eps) {
    const [x, y] = doEp(j);
    s += `<circle cx="${n(x)}" cy="${n(y)}" r="${muitos ? 2.5 : 4.5}" fill="${g.podcasts[g.eps[j][5]].cor}"/>`;
  }
  for (const i of p.livros) {
    const [x, y] = doLivro(i);
    const ponte = bits(g.livros[i][8]) > 1;
    s += `<circle cx="${n(x)}" cy="${n(y)}" r="${muitos ? 3 : 5.5}" fill="${ponte ? COR_PONTE : g.podcasts[Math.log2(g.livros[i][8])].cor}" fill-opacity="${ponte ? 1 : 0.75}"/>`;
  }
  return { svg: s + "</svg>", doLivro, doEp };
}
