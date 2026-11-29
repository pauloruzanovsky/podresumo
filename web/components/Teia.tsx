"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Compartilhar from "@/components/Compartilhar";
import Newsletter from "@/components/Newsletter";
import {
  ENFASE_DAS_CAPAS,
  criaMotor,
  vizinhanca,
  type GrupoTeia,
  type Margem,
  type MotorTeia,
  type Vizinhanca,
} from "@/components/teia/motor";
import { PainelAnos, PainelRankings, PainelRecentes } from "@/components/teia/Paineis";
import { hrefPessoa, linkAmazon } from "@/lib/links";
import { slugify } from "@/lib/slug";
import {
  COR_PONTE,
  FUNDO_TEIA,
  bits,
  semAcento,
  urlDaCapa,
  type EscolhaTeia,
  type FalaDaTeia,
  type GrafoTeia,
  type MetaTeia,
  type PontoTeia,
} from "@/lib/teiaComum";
import { textosTeia, type IdiomaTeia, type TextosTeia } from "@/lib/teiaTextos";
import { formatTimestamp } from "@/lib/tempo";

/**
 * A teia: todos os livros e episódios do acervo como pontos, um fio por
 * citação. Ocupa a tela inteira abaixo do menu e é sempre escura
 * (`data-theme="dark"` na caixa: as classes de tema valem com a paleta
 * escura aqui dentro, qualquer que seja o tema do site).
 *
 * O desenho mora em components/teia/motor (sigma, fora do React). Aqui ficam
 * a busca, a legenda que filtra por podcast, o cartão do que foi escolhido
 * (com a fala e o minuto — o que o site tem e os outros não) e os três modos
 * da barra de baixo: o período, o caminho entre dois livros e o passeio.
 *
 * Uma busca só, em vez de um filtro por tipo: são 7 mil livros, 3 mil autores
 * e 2 mil pessoas, e lista suspensa desse tamanho ninguém rola. O campo acha
 * livro, autor, pessoa (convidado ou quem citou) e episódio; as abas do
 * resultado restringem a um tipo. Autor e pessoa acendem um grupo de pontos.
 *
 * O que está aberto vai pro endereço, sem recarregar: /teia/livro/<slug>,
 * /teia/episodio/<slug> e /teia/pessoa/<slug> (que têm cartão de WhatsApp
 * próprio: app/teia/[tipo]/[slug]), /teia?autor=, ?caminho=a~b, ?dias=7 e
 * ?desde=&ate=. Este componente mora no layout (app/teia/layout.tsx) e lê o
 * endereço ao montar.
 *
 * A mesma tela serve a versão em inglês (/en/graph, `idioma="en"`), que tem
 * grafo próprio, só com os podcasts em inglês. Nenhuma frase mora aqui: todas
 * vêm de lib/teiaTextos, pelo contexto `Textos`.
 */

const Textos = createContext<TextosTeia>(textosTeia("pt"));
const useTextos = () => useContext(Textos);

/** Na legenda e nos cartões cabe pouco: "The Tim Ferriss Show" vira "Tim Ferriss". */
function nomeCurto(nome: string) {
  return nome.replace(/^The /, "").replace(/ (Podcast|Show)$/, "");
}

const linkMinuto = (video: string, seg: number) => `https://www.youtube.com/watch?v=${video}&t=${seg}s`;

/** Espaço que o cartão cobre: o motor desvia o foco dele. */
function margemDoCartao(caixa: HTMLElement | null): Margem {
  if (window.matchMedia("(min-width: 640px)").matches) return { direita: 400, baixo: 0, cima: 60 };
  return { direita: 0, baixo: (caixa?.clientHeight ?? 600) * 0.56, cima: 104 };
}
/** A tela em que cabem os números em volta da teia (components/teia/Paineis). */
const TELA_LARGA = "(min-width: 1400px) and (min-height: 660px)";
/**
 * A lista do período abre sozinha? No computador sim, ao lado da teia; no
 * celular ela cobriria o desenho. E em tela larga com os painéis ligados
 * também não: o ranking, que fica no mesmo canto, já mostra os primeiros do
 * período, e "Ver a lista" na barra abre a lista inteira.
 */
function abreALista(paineisLigados: boolean) {
  if (!window.matchMedia("(min-width: 640px)").matches) return false;
  return !(paineisLigados && window.matchMedia(TELA_LARGA).matches);
}
/** Sem cartão: sobram a busca em cima e a barra de baixo. */
const MARGEM_DO_PASSEIO: Margem = { direita: 0, baixo: 230, cima: 110 };
const MARGEM_DO_PERIODO: Margem = { direita: 0, baixo: 170, cima: 110 };

// ------------------------------------------------------------------ datas

/** Antes de qualquer episódio: "desde sempre". As datas comparam como texto. */
const INICIO = "0000-00-00";
/** A animação da linha do tempo começa aqui: antes disso há 4 episódios. */
const ANO_INICIAL = 2015;

interface Periodo {
  de: string;
  ate: string;
  /** Veio de um atalho ("últimos 7 dias"): o endereço guarda os dias, não as datas. */
  dias?: number;
}

function dia(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const hoje = () => dia(new Date());
function ultimosDias(dias: number): Periodo {
  const de = new Date();
  de.setDate(de.getDate() - dias);
  return { de: dia(de), ate: hoje(), dias };
}

// ------------------------------------------------------------------ índice

interface Autor {
  nome: string;
  livros: number[];
  /** Soma dos episódios em que os livros dele foram citados. */
  citacoes: number;
}

interface Pessoa {
  /** Índice em `grafo.pessoas`. */
  i: number;
  nome: string;
  /** [livro, episódio, minuto] de cada citação que ela fez. */
  citou: [number, number, number][];
  /** Episódios em que foi convidada. */
  participou: number[];
}

/** O que a busca e os cartões de grupo consultam, montado uma vez. */
interface Indice {
  livros: string[];
  eps: string[];
  autores: (Autor & { chave: string })[];
  autorPorNome: Map<string, Autor>;
  pessoas: (Pessoa & { chave: string })[];
  pessoaPorIndice: Map<number, Pessoa>;
}

interface Base {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  indice: Indice;
}

function indexa(g: GrafoTeia, viz: Vizinhanca): Indice {
  const autorPorNome = new Map<string, Autor>();
  g.livros.forEach((l, i) => {
    if (!l[3]) return;
    let a = autorPorNome.get(l[3]);
    if (!a) autorPorNome.set(l[3], (a = { nome: l[3], livros: [], citacoes: 0 }));
    a.livros.push(i);
    a.citacoes += l[6];
  });

  const pessoaPorIndice = new Map<number, Pessoa>();
  const pessoa = (i: number) => {
    let p = pessoaPorIndice.get(i);
    if (!p) pessoaPorIndice.set(i, (p = { i, nome: g.pessoas[i], citou: [], participou: [] }));
    return p;
  };
  viz.epsDoLivro.forEach((lista, livro) => {
    for (const [ep, seg, quem] of lista) if (quem >= 0) pessoa(quem).citou.push([livro, ep, seg]);
  });
  g.eps.forEach((e, j) => {
    for (const quem of e[7]) pessoa(quem).participou.push(j);
  });

  return {
    livros: g.livros.map((l) => semAcento(`${l[2]} ${l[3] || ""}`)),
    eps: g.eps.map((e) => semAcento(e[2])),
    autores: [...autorPorNome.values()].map((a) => ({ ...a, chave: semAcento(a.nome) })),
    autorPorNome,
    pessoas: [...pessoaPorIndice.values()].map((p) => ({ ...p, chave: semAcento(p.nome) })),
    pessoaPorIndice,
  };
}

/**
 * O caminho mais curto de um livro a outro, alternando livro e episódio
 * (busca em largura: a teia inteira tem 10 mil pontos). Null se os dois estão
 * em ilhas separadas.
 */
function caminhoEntre(de: number, para: number, viz: Vizinhanca): PontoTeia[] | null {
  const nLivros = viz.epsDoLivro.length;
  // livro i é o nó i; episódio j é o nó nLivros + j
  const anterior = new Int32Array(nLivros + viz.livrosDoEp.length).fill(-1);
  const fila = [de];
  anterior[de] = de;
  for (let h = 0; h < fila.length && anterior[para] < 0; h++) {
    const no = fila[h];
    const vizinhos =
      no < nLivros ? viz.epsDoLivro[no].map(([j]) => nLivros + j) : viz.livrosDoEp[no - nLivros].map(([i]) => i);
    for (const v of vizinhos)
      if (anterior[v] < 0) {
        anterior[v] = no;
        fila.push(v);
      }
  }
  if (anterior[para] < 0) return null;
  const volta: number[] = [];
  for (let no = para; ; no = anterior[no]) {
    volta.push(no);
    if (no === de) break;
  }
  return volta
    .reverse()
    .map((no) => (no < nLivros ? { tipo: "l", i: no } : { tipo: "e", i: no - nLivros }));
}

/** Os livros que mais aparecem nos mesmos episódios que este. */
function citadosJunto(i: number, g: GrafoTeia, viz: Vizinhanca, quantos: number) {
  const vezes = new Map<number, number>();
  for (const [j] of viz.epsDoLivro[i])
    for (const [k] of viz.livrosDoEp[j]) if (k !== i) vezes.set(k, (vezes.get(k) ?? 0) + 1);
  return [...vezes.entries()]
    .sort((a, b) => b[1] - a[1] || g.livros[b[0]][6] - g.livros[a[0]][6])
    .slice(0, quantos)
    .map(([k]) => k);
}

const POSICOES = new WeakMap<GrafoTeia, { lugar: Uint32Array; empate: Uint32Array }>();

/**
 * O lugar de cada livro entre os mais citados, pelos episódios de fora da
 * casa, como nos rankings do site e no tamanho do ponto: pelo total, os livros
 * do Tim Ferriss citados no programa dele passavam a Bíblia. Empate divide o
 * lugar e o seguinte pula: 1º, 2º, 2º, 4º. `empate` diz com quantos outros o
 * livro divide.
 */
function posicoes(g: GrafoTeia) {
  let p = POSICOES.get(g);
  if (!p) {
    const n = g.livros.length;
    const ordem = Array.from({ length: n }, (_, i) => i).sort((a, b) => g.livros[b][7] - g.livros[a][7]);
    const lugar = new Uint32Array(n);
    const empate = new Uint32Array(n);
    for (let de = 0; de < n; ) {
      let ate = de;
      while (ate < n && g.livros[ordem[ate]][7] === g.livros[ordem[de]][7]) ate++;
      for (let k = de; k < ate; k++) {
        lugar[ordem[k]] = de + 1;
        empate[ordem[k]] = ate - de - 1;
      }
      de = ate;
    }
    p = { lugar, empate };
    POSICOES.set(g, p);
  }
  return p;
}

/** Os pontos e fios que um autor, uma pessoa ou um caminho acendem. */
function grupoDe(escolha: EscolhaTeia, { viz, indice }: Base): GrupoTeia | null {
  if (escolha.tipo === "a") {
    const autor = indice.autorPorNome.get(escolha.nome);
    if (!autor) return null;
    const livros = new Set(autor.livros);
    const eps = new Set<number>();
    for (const i of autor.livros) for (const [j] of viz.epsDoLivro[i]) eps.add(j);
    return { livros: autor.livros, eps: [...eps], liga: (f) => livros.has(f.l) };
  }
  if (escolha.tipo === "p") {
    const pessoa = indice.pessoaPorIndice.get(escolha.i);
    if (!pessoa) return null;
    const quem = escolha.i;
    return {
      livros: [...new Set(pessoa.citou.map((c) => c[0]))],
      eps: [...new Set([...pessoa.citou.map((c) => c[1]), ...pessoa.participou])],
      liga: (f) => f.q === quem,
    };
  }
  if (escolha.tipo === "c") {
    const passos = caminhoEntre(escolha.de, escolha.para, viz);
    if (!passos) return { livros: [escolha.de, escolha.para], eps: [], liga: () => false };
    const fios = new Set<string>();
    for (let k = 0; k + 1 < passos.length; k++) {
      const [livro, ep] = passos[k].tipo === "l" ? [passos[k].i, passos[k + 1].i] : [passos[k + 1].i, passos[k].i];
      fios.add(`${livro}|${ep}`);
    }
    return {
      livros: passos.filter((p) => p.tipo === "l").map((p) => p.i),
      eps: passos.filter((p) => p.tipo === "e").map((p) => p.i),
      liga: (f) => fios.has(`${f.l}|${f.e}`),
    };
  }
  return null;
}

function chaveDe(e: EscolhaTeia) {
  if (e.tipo === "a") return `a:${e.nome}`;
  if (e.tipo === "c") return `c:${e.de}-${e.para}`;
  return `${e.tipo}${e.i}`;
}

/** O endereço do que está aberto (o que o botão de compartilhar manda). */
function enderecoDe(e: EscolhaTeia, g: GrafoTeia, { rota }: TextosTeia) {
  if (e.tipo === "l") return `${rota.base}/${rota.livro}/${g.livros[e.i][4]}`;
  if (e.tipo === "e") return `${rota.base}/${rota.episodio}/${g.eps[e.i][3]}`;
  if (e.tipo === "p") return `${rota.base}/${rota.pessoa}/${slugify(g.pessoas[e.i])}`;
  if (e.tipo === "c") return `${rota.base}?${rota.caminho}=${g.livros[e.de][4]}~${g.livros[e.para][4]}`;
  return `${rota.base}?${rota.autor}=${encodeURIComponent((e as { nome: string }).nome)}`;
}

/** O que o endereço pede pra abrir: um ponto, um grupo ou um período. */
function leEndereco(
  { grafo: g, indice }: Base,
  { rota }: TextosTeia
): { escolha: EscolhaTeia | null; periodo: Periodo | null } {
  const q = new URLSearchParams(window.location.search);
  const [, tipo, slugDoCaminho] = window.location.pathname.slice(rota.base.length).split("/");
  const slug = slugDoCaminho ? decodeURIComponent(slugDoCaminho) : null;
  const livro = tipo === rota.livro ? slug : q.get(rota.livro);
  const episodio = tipo === rota.episodio ? slug : q.get(rota.episodio);
  const pessoa = tipo === rota.pessoa ? slug : q.get(rota.pessoa);
  const autor = q.get(rota.autor);
  const caminho = q.get(rota.caminho)?.split("~");
  // na teia em inglês o endereço em português do livro (10º campo) também abre
  const acha = (s: string) => g.livros.findIndex((l) => l[4] === s || l[9] === s);

  let escolha: EscolhaTeia | null = null;
  if (livro) {
    const i = acha(livro);
    if (i >= 0) escolha = { tipo: "l", i };
  } else if (episodio) {
    const i = g.eps.findIndex((e) => e[3] === episodio);
    if (i >= 0) escolha = { tipo: "e", i };
  } else if (pessoa) {
    const p = indice.pessoas.find((x) => slugify(x.nome) === pessoa);
    if (p) escolha = { tipo: "p", i: p.i };
  } else if (autor && indice.autorPorNome.has(autor)) {
    escolha = { tipo: "a", nome: autor };
  } else if (caminho?.length === 2) {
    const [de, para] = caminho.map(acha);
    if (de >= 0 && para >= 0) escolha = { tipo: "c", de, para };
  }

  let periodo: Periodo | null = null;
  const dias = Number(q.get(rota.dias));
  const data = /^\d{4}-\d{2}-\d{2}$/;
  if (dias > 0 && dias <= 3660) periodo = ultimosDias(Math.round(dias));
  else if (data.test(q.get(rota.desde) ?? "") || data.test(q.get(rota.ate) ?? ""))
    periodo = { de: q.get(rota.desde) || INICIO, ate: q.get(rota.ate) || hoje() };
  return { escolha, periodo };
}

// ------------------------------------------------------------------ peças

function Minuto({
  video,
  seg,
  titulo,
  rotulo,
}: {
  video: string;
  seg: number;
  titulo: string;
  /** Com texto ("Ouvir"), vira o botão do destaque; sem, só o minuto. */
  rotulo?: string;
}) {
  if (seg < 0) return null;
  return (
    // components/PlayerTrecho pega o clique e toca aqui mesmo, no minuto
    <a
      href={linkMinuto(video, seg)}
      data-trecho={titulo}
      target="_blank"
      rel="noopener noreferrer"
      className={`shrink-0 inline-flex items-center gap-1.5 rounded-full bg-accent/15 hover:bg-accent/25 text-accent-light font-mono transition-colors ${
        rotulo ? "px-3.5 py-2 text-[13px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      <svg className="w-2.5 h-2.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M8 5v14l11-7z" />
      </svg>
      {rotulo && <span className="font-sans font-semibold">{rotulo}</span>}
      {formatTimestamp(seg)}
    </a>
  );
}

function Bolinha({ cor, className = "" }: { cor: string; className?: string }) {
  return (
    <span
      className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${className}`}
      style={{ background: cor }}
      aria-hidden="true"
    />
  );
}

/** A cor que o livro tem na teia: ouro se é ponte, senão a do podcast dele. */
function corDoLivro(g: GrafoTeia, i: number) {
  const mascara = g.livros[i][8];
  return bits(mascara) > 1 ? COR_PONTE : g.podcasts[Math.log2(mascara)].cor;
}

function MiniCapa({ grafo, i, className = "w-8" }: { grafo: GrafoTeia; i: number; className?: string }) {
  const capa = urlDaCapa(grafo.livros[i][5]);
  return (
    <span
      className={`relative block aspect-[2/3] shrink-0 rounded-[3px] overflow-hidden ${className}`}
      style={{ background: corDoLivro(grafo, i), opacity: capa ? 1 : 0.55 }}
    >
      {capa && <img src={capa} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
    </span>
  );
}

interface PropsCartao {
  grafo: GrafoTeia;
  escolhe: (e: EscolhaTeia) => void;
  realca: (p: PontoTeia | null) => void;
}

/** Uma linha de livro nos cartões: abre o livro; o mouse em cima o marca na teia. */
function LinhaLivro({
  grafo,
  i,
  detalhe,
  escolhe,
  realca,
  children,
}: PropsCartao & {
  i: number;
  /** Linha menor abaixo do título; sem ela, o autor. */
  detalhe?: string;
  /** O que vai à direita (o minuto). */
  children?: React.ReactNode;
}) {
  const l = grafo.livros[i];
  const embaixo = detalhe ?? (l[3] || "");
  return (
    <li
      className="flex items-center gap-3 py-2.5 border-b border-border last:border-0"
      onMouseEnter={() => realca({ tipo: "l", i })}
      onMouseLeave={() => realca(null)}
    >
      <button
        type="button"
        onClick={() => escolhe({ tipo: "l", i })}
        className="group flex items-center gap-3 min-w-0 flex-1 text-left"
      >
        <MiniCapa grafo={grafo} i={i} />
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-snug line-clamp-2 group-hover:text-accent-light transition-colors">
            {l[2]}
          </span>
          {embaixo && <span className="block text-xs text-muted truncate">{embaixo}</span>}
        </span>
      </button>
      {children}
    </li>
  );
}

/** Uma linha de episódio: abre o episódio; o mouse em cima o marca na teia. */
function LinhaEpisodio({ grafo, j, escolhe, realca, children }: PropsCartao & { j: number; children?: React.ReactNode }) {
  const e = grafo.eps[j];
  return (
    <li
      className="flex items-center gap-3 py-2.5 border-b border-border last:border-0"
      onMouseEnter={() => realca({ tipo: "e", i: j })}
      onMouseLeave={() => realca(null)}
    >
      <button
        type="button"
        onClick={() => escolhe({ tipo: "e", i: j })}
        className="flex items-start gap-2 min-w-0 flex-1 text-left text-sm hover:text-accent-light transition-colors"
      >
        <Bolinha cor={grafo.podcasts[e[5]].cor} className="mt-1.5" />
        <span className="line-clamp-2">{e[2]}</span>
      </button>
      {children}
    </li>
  );
}

const CHEIO =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-accent hover:bg-accent-hover text-on-accent text-sm font-semibold rounded-full transition-colors";
const VAZADO =
  "inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-border bg-background/60 hover:bg-card-hover text-sm font-medium rounded-full transition-colors";
const TITULO_LISTA = "text-[11px] font-semibold text-muted uppercase tracking-widest mt-6";
const ROTULO = "text-[11px] font-semibold uppercase tracking-widest text-muted";

const MAX_LINHAS = 40;

/** O botão principal do cartão e, ao lado, o de compartilhar a vista. */
function Acoes({
  children,
  caminho,
  titulo,
}: {
  /** O botão principal; pode faltar. */
  children?: React.ReactNode;
  /** O endereço desta vista: tem cartão de WhatsApp próprio (app/teia/[tipo]/[slug]). */
  caminho: string;
  titulo: string;
}) {
  const t = useTextos();
  return (
    <div className="flex items-center gap-2 mt-4">
      {children}
      {/* sem botão principal (a versão em inglês não tem página de pessoa), o de compartilhar ganha nome */}
      <Compartilhar
        caminho={caminho}
        titulo={titulo}
        rotulo={t.compartilhar}
        copiado={t.linkCopiado}
        texto={children ? undefined : t.compartilhar}
      />
    </div>
  );
}

function CartaoLivro({
  grafo,
  viz,
  i,
  falas,
  escolhe,
  realca,
}: PropsCartao & { viz: Vizinhanca; i: number; falas: FalaDaTeia[] | null }) {
  const t = useTextos();
  const l = grafo.livros[i];
  const capa = urlDaCapa(l[5]);
  const podcasts = grafo.podcasts.filter((_, k) => l[8] & (1 << k));
  // a página do livro é em português: na teia em inglês o endereço dela é o 10º campo
  const paginaDoLivro = `/livro/${l[9] ?? l[4]}`;
  const juntos = useMemo(() => citadosJunto(i, grafo, viz, 5), [i, grafo, viz]);
  const { lugar, empate } = posicoes(grafo);

  // O destaque segue a página do livro: fala literal, em português antes de
  // inglês, recomendação antes de menção, a mais recente. O resto, por data.
  const { destaque, resto } = useMemo(() => {
    if (!falas) return { destaque: null, resto: null };
    const data = (f: FalaDaTeia) => String(grafo.eps[f[0]][6] || "");
    const ingles = (f: FalaDaTeia) => Number(grafo.podcasts[grafo.eps[f[0]][5]].ingles);
    const porData = [...falas].sort((a, b) => data(b).localeCompare(data(a)));
    const melhor = [...porData].sort(
      (a, b) => b[4] - a[4] || ingles(a) - ingles(b) || b[5] - a[5]
    )[0];
    const serve = melhor?.[3] ? melhor : null;
    return { destaque: serve, resto: porData.filter((f) => f !== serve) };
  }, [falas, grafo]);

  return (
    <>
      <div className="flex gap-4">
        {capa && (
          <img
            src={capa}
            alt=""
            className="w-[84px] shrink-0 self-start rounded-md shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)]"
          />
        )}
        <div className="min-w-0">
          <p className={ROTULO}>{t.livro}</p>
          <h2 className="font-serif text-xl font-semibold leading-tight mt-1">{l[2]}</h2>
          {l[3] !== 0 && (
            <button
              type="button"
              onClick={() => escolhe({ tipo: "a", nome: l[3] as string })}
              title={t.verAutor}
              className="text-sm text-muted hover:text-accent-light underline decoration-border underline-offset-4 mt-1 text-left transition-colors"
            >
              {l[3]}
            </button>
          )}
          <p className="text-xs text-muted mt-2.5 leading-relaxed">
            <span className="font-semibold text-foreground">{t.eps(l[6])}</span>
            {podcasts.length > 1 && ` · ${podcasts.length} podcasts`}
          </p>
          {l[7] > 0 ? (
            <p className="text-xs text-muted mt-1 leading-relaxed" title={t.lugarExplica}>
              <span className="font-semibold text-accent-light">{t.lugar(lugar[i])}</span>{" "}
              {t.deMaisCitados(grafo.livros.length)}
              {empate[i] > 0 && t.empatado(empate[i])}
              {l[7] < l[6] && t.contamDeFora(l[7])}
            </p>
          ) : (
            <p className="text-xs text-muted mt-1 leading-relaxed">{t.foraDoRanking}</p>
          )}
          <div className="flex flex-wrap gap-1 mt-1.5">
            {podcasts.map((p) => (
              <span key={p.nome} title={p.nome}>
                <Bolinha cor={p.cor} />
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Comprar é o botão cheio, como na página do livro: é o que paga o site */}
      <Acoes caminho={enderecoDe({ tipo: "l", i }, grafo, t)} titulo={t.naTeia(l[2])}>
        <a
          href={linkAmazon({ titulo: l[2], autor: l[3] || null }, t.loja)}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className={`${CHEIO} flex-1`}
        >
          {t.comprar}
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 17L17 7M9 7h8v8" />
          </svg>
        </a>
      </Acoes>
      {t.abrirLivro && (
        <Link href={paginaDoLivro} className={`${VAZADO} w-full mt-2`}>
          {t.abrirLivro}
        </Link>
      )}
      {t.afiliado && <p className="text-[11px] text-muted leading-snug mt-2.5">{t.afiliado}</p>}

      {!falas && <p className="text-sm text-muted mt-6">{t.buscandoFalas}</p>}

      {destaque && (
        <figure
          className="mt-5 p-4 rounded-2xl bg-background/50 border border-border"
          onMouseEnter={() => realca({ tipo: "e", i: destaque[0] })}
          onMouseLeave={() => realca(null)}
        >
          {destaque[4] ? (
            <blockquote className="font-serif text-lg leading-snug">“{destaque[3]}”</blockquote>
          ) : (
            <p className="text-[15px] leading-snug text-foreground/90">{destaque[3]}</p>
          )}
          <figcaption className="flex items-end justify-between gap-3 mt-3.5">
            <span className="min-w-0">
              {destaque[2] !== 0 && <span className="block text-sm font-semibold truncate">— {destaque[2]}</span>}
              <button
                type="button"
                onClick={() => escolhe({ tipo: "e", i: destaque[0] })}
                className="block max-w-full truncate text-xs text-muted hover:text-foreground text-left mt-0.5 transition-colors"
              >
                {grafo.eps[destaque[0]][2]}
              </button>
            </span>
            <Minuto
              video={grafo.eps[destaque[0]][4]}
              seg={destaque[1]}
              titulo={`${l[2]}${destaque[2] ? ` — ${destaque[2]}` : ""}`}
              rotulo={t.ouvir}
            />
          </figcaption>
        </figure>
      )}

      {juntos.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>{t.citadosJunto}</h3>
          <div className="grid grid-cols-5 gap-2 mt-2.5">
            {juntos.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => escolhe({ tipo: "l", i: k })}
                onMouseEnter={() => realca({ tipo: "l", i: k })}
                onMouseLeave={() => realca(null)}
                title={grafo.livros[k][2]}
                className="group text-left"
              >
                <MiniCapa grafo={grafo} i={k} className="w-full group-hover:-translate-y-0.5 transition-transform" />
                <span className="block text-[10px] leading-tight text-muted group-hover:text-foreground line-clamp-2 mt-1.5 transition-colors">
                  {grafo.livros[k][2]}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {resto && resto.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>{destaque ? t.outrasCitacoes : t.oQueDisseram}</h3>
          <ul className="mt-1">
            {resto.slice(0, MAX_LINHAS).map(([j, seg, quem, texto, literal]) => {
              const e = grafo.eps[j];
              return (
                // o mouse sobre a fala marca na teia o episódio de onde ela veio
                <li
                  key={j}
                  className="-mx-2 px-2 py-3.5 rounded-lg border-b border-border last:border-0 hover:bg-card-hover/60 transition-colors"
                  onMouseEnter={() => realca({ tipo: "e", i: j })}
                  onMouseLeave={() => realca(null)}
                >
                  <button
                    type="button"
                    onClick={() => escolhe({ tipo: "e", i: j })}
                    className="flex items-start gap-2 text-left text-xs text-muted hover:text-foreground transition-colors"
                  >
                    <Bolinha cor={grafo.podcasts[e[5]].cor} className="mt-[3px]" />
                    <span className="line-clamp-2">{e[2]}</span>
                  </button>
                  {texto &&
                    (literal ? (
                      <blockquote className="font-serif text-[15px] leading-snug mt-2">“{texto}”</blockquote>
                    ) : (
                      <p className="text-sm text-foreground/80 leading-snug mt-2">{texto}</p>
                    ))}
                  <div className="flex items-center justify-between gap-3 mt-2.5">
                    <span className="text-xs font-semibold min-w-0 truncate">{quem ? `— ${quem}` : ""}</span>
                    <Minuto video={e[4]} seg={seg} titulo={`${l[2]}${quem ? ` — ${quem}` : ""}`} />
                  </div>
                </li>
              );
            })}
          </ul>
          {resto.length > MAX_LINHAS && (
            <Link href={paginaDoLivro} className="block text-sm text-accent-light hover:underline mt-3">
              {t.verCitacoesDoLivro(resto.length + 1)}
            </Link>
          )}
        </>
      )}
    </>
  );
}

function CartaoEpisodio({ grafo, viz, j, escolhe, realca }: PropsCartao & { viz: Vizinhanca; j: number }) {
  const t = useTextos();
  const e = grafo.eps[j];
  const p = grafo.podcasts[e[5]];
  // na ordem em que apareceram na conversa
  const livros = useMemo(
    () => [...viz.livrosDoEp[j]].sort((a, b) => (a[1] < 0 ? 1e9 : a[1]) - (b[1] < 0 ? 1e9 : b[1])),
    [viz, j]
  );

  return (
    <>
      <img
        src={`https://i.ytimg.com/vi/${e[4]}/mqdefault.jpg`}
        alt=""
        className="w-full aspect-video object-cover rounded-xl bg-card-hover"
      />
      <p className={`flex items-center gap-2 mt-4 ${ROTULO}`}>
        <Bolinha cor={p.cor} />
        {nomeCurto(p.nome)}
        {t.dataCurta(e[6]) && <span className="font-normal normal-case tracking-normal">· {t.dataCurta(e[6])}</span>}
      </p>
      <h2 className="font-serif text-lg font-semibold leading-snug mt-1.5">{e[2]}</h2>
      {e[7].length > 0 && (
        <p className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted mt-1.5">
          {e[7].map((quem) => (
            <button
              key={quem}
              type="button"
              onClick={() => escolhe({ tipo: "p", i: quem })}
              title={t.verPessoa}
              className="hover:text-accent-light underline decoration-border underline-offset-4 transition-colors"
            >
              {grafo.pessoas[quem]}
            </button>
          ))}
        </p>
      )}

      <Acoes caminho={enderecoDe({ tipo: "e", i: j }, grafo, t)} titulo={t.naTeia(e[2])}>
        {t.idioma === "en" ? (
          // a página do episódio é em português: em inglês o botão leva ao vídeo
          <a
            href={`https://www.youtube.com/watch?v=${e[4]}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${CHEIO} flex-1`}
          >
            {t.abrirEpisodio}
          </a>
        ) : (
          <Link href={`/episodio/${e[3]}`} className={`${CHEIO} flex-1`}>
            {t.abrirEpisodio}
          </Link>
        )}
      </Acoes>

      <h3 className={TITULO_LISTA}>{t.livrosCitados(livros.length)}</h3>
      <ul className="mt-1">
        {livros.map(([i, seg]) => (
          <LinhaLivro key={i} grafo={grafo} i={i} escolhe={escolhe} realca={realca}>
            <Minuto video={e[4]} seg={seg} titulo={grafo.livros[i][2]} />
          </LinhaLivro>
        ))}
      </ul>
    </>
  );
}

function CartaoAutor({ grafo, autor, escolhe, realca }: PropsCartao & { autor: Autor }) {
  const t = useTextos();
  const livros = useMemo(
    () => [...autor.livros].sort((a, b) => grafo.livros[b][6] - grafo.livros[a][6]),
    [autor, grafo]
  );
  return (
    <>
      <p className={ROTULO}>{t.autor}</p>
      <h2 className="font-serif text-2xl font-semibold leading-tight mt-1">{autor.nome}</h2>
      <p className="text-sm text-muted mt-3">
        <span className="font-semibold text-foreground">{t.livros(livros.length)}</span>
        {t.autorResumo(autor.citacoes)}
      </p>
      <Acoes caminho={enderecoDe({ tipo: "a", nome: autor.nome }, grafo, t)} titulo={t.livrosDe(autor.nome)}>
        {t.idioma === "en" ? (
          // a busca do site é em português: em inglês o botão procura o autor na Amazon
          <a
            href={linkAmazon({ titulo: autor.nome }, t.loja)}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className={`${CHEIO} flex-1`}
          >
            {t.buscarAutor}
          </a>
        ) : (
          <Link href={`/busca?q=${encodeURIComponent(autor.nome)}`} className={`${CHEIO} flex-1`}>
            {t.buscarAutor}
          </Link>
        )}
      </Acoes>
      {t.afiliado && <p className="text-[11px] text-muted leading-snug mt-2.5">{t.afiliado}</p>}

      <h3 className={TITULO_LISTA}>{t.osLivros}</h3>
      <ul className="mt-1">
        {livros.slice(0, MAX_LINHAS).map((i) => (
          <LinhaLivro
            key={i}
            grafo={grafo}
            i={i}
            detalhe={t.eps(grafo.livros[i][6])}
            escolhe={escolhe}
            realca={realca}
          />
        ))}
      </ul>
    </>
  );
}

function CartaoPessoa({ grafo, pessoa, escolhe, realca }: PropsCartao & { pessoa: Pessoa }) {
  const t = useTextos();
  const abrirPagina = t.abrirPessoa(pessoa.nome.split(" ")[0]);
  // as citações mais recentes primeiro
  const citou = useMemo(
    () =>
      [...pessoa.citou].sort((a, b) =>
        String(grafo.eps[b[1]][6] || "").localeCompare(String(grafo.eps[a[1]][6] || ""))
      ),
    [pessoa, grafo]
  );
  const livros = new Set(pessoa.citou.map((c) => c[0])).size;
  const epsComCitacao = new Set(pessoa.citou.map((c) => c[1])).size;

  return (
    <>
      <p className={ROTULO}>{t.pessoa}</p>
      <h2 className="font-serif text-2xl font-semibold leading-tight mt-1">{pessoa.nome}</h2>
      <p className="text-sm text-muted mt-3 leading-relaxed">
        {livros > 0 ? (
          <>
            {t.citou} <span className="font-semibold text-foreground">{t.livros(livros)}</span> {t.em}{" "}
            {t.eps(epsComCitacao)}.
          </>
        ) : (
          t.naoCitou
        )}
        {pessoa.participou.length > 0 && t.participou(pessoa.participou.length)}
      </p>
      <Acoes caminho={enderecoDe({ tipo: "p", i: pessoa.i }, grafo, t)} titulo={t.teiaDe(pessoa.nome)}>
        {abrirPagina && (
          <Link href={hrefPessoa(pessoa.nome)} className={`${CHEIO} flex-1`}>
            {abrirPagina}
          </Link>
        )}
      </Acoes>

      {citou.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>{t.oQueCitou}</h3>
          <ul className="mt-1">
            {citou.slice(0, MAX_LINHAS).map(([i, j, seg]) => (
              <LinhaLivro
                key={`${i}-${j}`}
                grafo={grafo}
                i={i}
                detalhe={grafo.eps[j][2]}
                escolhe={escolhe}
                realca={realca}
              >
                <Minuto video={grafo.eps[j][4]} seg={seg} titulo={`${grafo.livros[i][2]} — ${pessoa.nome}`} />
              </LinhaLivro>
            ))}
          </ul>
          {citou.length > MAX_LINHAS && (
            <Link href={hrefPessoa(pessoa.nome)} className="block text-sm text-accent-light hover:underline mt-3">
              {t.verCitacoesDaPessoa(citou.length, pessoa.nome)}
            </Link>
          )}
        </>
      )}

      {citou.length === 0 && pessoa.participou.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>{t.epsParticipou}</h3>
          <ul className="mt-1">
            {pessoa.participou.map((j) => (
              <LinhaEpisodio key={j} grafo={grafo} j={j} escolhe={escolhe} realca={realca} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** De um livro a outro: os livros e, entre eles, o episódio que cita os dois. */
function CartaoCaminho({
  grafo,
  viz,
  de,
  para,
  escolhe,
  realca,
}: PropsCartao & { viz: Vizinhanca; de: number; para: number }) {
  const t = useTextos();
  const passos = useMemo(() => caminhoEntre(de, para, viz), [de, para, viz]);
  const minuto = (livro: number, ep: number) => viz.livrosDoEp[ep].find(([i]) => i === livro)?.[1] ?? -1;
  const saltos = passos ? (passos.length - 1) / 2 : 0;

  return (
    <>
      <p className={ROTULO}>{t.caminho}</p>
      <h2 className="font-serif text-xl font-semibold leading-tight mt-1">
        {t.deA(grafo.livros[de][2], grafo.livros[para][2])}
      </h2>
      {!passos ? (
        <p className="text-sm text-muted mt-3 leading-relaxed">{t.semCaminho}</p>
      ) : (
        <>
          <p className="text-sm text-muted mt-3 leading-relaxed">
            {saltos === 0 ? t.mesmoLivro : saltos === 1 ? t.mesmoEpisodio : t.saltos(saltos)}
          </p>
          <Acoes
            caminho={enderecoDe({ tipo: "c", de, para }, grafo, t)}
            titulo={t.naTeia(t.deA(grafo.livros[de][2], grafo.livros[para][2]))}
          >
            <button type="button" onClick={() => escolhe({ tipo: "c", de: para, para: de })} className={`${VAZADO} flex-1`}>
              {t.inverter}
            </button>
          </Acoes>
          <ol className="mt-5">
            {passos.map((p, k) =>
              p.tipo === "l" ? (
                <LinhaLivro key={`l${p.i}`} grafo={grafo} i={p.i} escolhe={escolhe} realca={realca} />
              ) : (
                <li
                  key={`e${p.i}`}
                  className="ml-4 pl-5 py-3 border-l-2 border-border"
                  onMouseEnter={() => realca({ tipo: "e", i: p.i })}
                  onMouseLeave={() => realca(null)}
                >
                  <button
                    type="button"
                    onClick={() => escolhe({ tipo: "e", i: p.i })}
                    className="flex items-start gap-2 text-left text-xs text-muted hover:text-foreground transition-colors"
                  >
                    <Bolinha cor={grafo.podcasts[grafo.eps[p.i][5]].cor} className="mt-[3px]" />
                    <span className="line-clamp-2">{grafo.eps[p.i][2]}</span>
                  </button>
                  <div className="flex gap-2 mt-2">
                    {[passos[k - 1].i, passos[k + 1].i].map((livro) => (
                      <Minuto
                        key={livro}
                        video={grafo.eps[p.i][4]}
                        seg={minuto(livro, p.i)}
                        titulo={grafo.livros[livro][2]}
                      />
                    ))}
                  </div>
                </li>
              )
            )}
          </ol>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ período

/**
 * O que cai num período: os episódios lançados nele e os livros que citaram,
 * com o número de episódios de fora da casa em que cada um apareceu (0 pro
 * livro que só foi citado no podcast do próprio autor).
 */
function contaPeriodo(p: Periodo, g: GrafoTeia, viz: Vizinhanca) {
  let eps = 0;
  const livros = new Map<number, number>();
  /** Livros do período em cada podcast, pra legenda. */
  const porPodcast = g.podcasts.map(() => new Set<number>());
  g.eps.forEach((e, j) => {
    const data = e[6] || "";
    if (data < p.de || data > p.ate) return;
    eps += 1;
    for (const [i] of viz.livrosDoEp[j]) {
      // O livro do apresentador citado no programa dele entra na lista, mas
      // não soma, como nos rankings e no tamanho do ponto: senão a lista de
      // 2021 abria com os livros do Tim Ferriss e o grafo os mostrava pequenos.
      const daCasa = Boolean((g.casa?.[i] ?? 0) & (1 << e[5]));
      livros.set(i, (livros.get(i) ?? 0) + (daCasa ? 0 : 1));
      porPodcast[e[5]].add(i);
    }
  });
  return { eps, livros, porPodcast: porPodcast.map((s) => s.size) };
}

function nomeDoPeriodo(p: Periodo, t: TextosTeia) {
  if (p.dias) return t.ultimosDias(p.dias);
  return t.entreDatas(p.de === INICIO ? null : t.dataCurta(p.de), t.dataCurta(p.ate));
}

function CartaoPeriodo({
  grafo,
  periodo,
  livros,
  eps,
  escolhe,
  realca,
}: PropsCartao & { periodo: Periodo; livros: Map<number, number>; eps: number }) {
  const t = useTextos();
  // os mais citados no período primeiro; no empate, os mais citados da teia
  const lista = useMemo(
    () => [...livros.entries()].sort((a, b) => b[1] - a[1] || grafo.livros[b[0]][7] - grafo.livros[a[0]][7]),
    [livros, grafo]
  );
  return (
    <>
      <p className={ROTULO}>{t.periodoRotulo}</p>
      <h2 className="font-serif text-xl font-semibold leading-tight mt-1">
        {t.livrosCitados(lista.length)} {nomeDoPeriodo(periodo, t)}
      </h2>
      <p className="text-sm text-muted mt-3">{t.emEpsLancados(eps)}</p>
      <ul className="mt-4">
        {lista.slice(0, 80).map(([i, vezes]) => (
          <LinhaLivro
            key={i}
            grafo={grafo}
            i={i}
            detalhe={`${grafo.livros[i][3] || t.livro}${vezes > 1 ? t.epsNoPeriodo(vezes) : ""}`}
            escolhe={escolhe}
            realca={realca}
          />
        ))}
      </ul>
      {lista.length > 80 && <p className="text-xs text-muted mt-3">{t.eMais(lista.length - 80)}</p>}
    </>
  );
}

// ------------------------------------------------------------------ passeio

interface Passo {
  texto: string;
  foco?: PontoTeia;
  grupo?: GrupoTeia;
  filtro?: number;
  voa?: PontoTeia[];
  /** O cartão que "Abrir" mostra (e encerra o passeio). */
  abrir?: EscolhaTeia;
}

/**
 * As paradas do passeio: o primeiro colocado de cada coisa (livro, autor,
 * podcast, episódio, ponte, convidado), tirado dos próprios dados, então o
 * roteiro não envelhece. "Mais citado" conta só citação de fora da casa, como
 * o tamanho dos pontos: senão o Tim Ferriss ganhava tudo citando a si mesmo.
 */
function montaPasseio(base: Base, meta: MetaTeia, t: TextosTeia): Passo[] {
  const { grafo: g, viz, indice } = base;
  const doPodcast = (k: number) =>
    g.eps.flatMap((e, j): PontoTeia[] => (e[5] === k ? [{ tipo: "e", i: j }] : []));
  const passos: Passo[] = [
    {
      texto: t.passos.abertura(meta.citacoes, meta.podcasts.length),
    },
  ];

  const livro = g.livros.reduce((m, l, i) => (l[7] > g.livros[m][7] ? i : m), 0);
  passos.push({
    texto: t.passos.livro(g.livros[livro][2], g.livros[livro][6], bits(g.livros[livro][8])),
    foco: { tipo: "l", i: livro },
    abrir: { tipo: "l", i: livro },
  });

  const porAutor = new Map<string, number>();
  for (const l of g.livros) if (l[3]) porAutor.set(l[3], (porAutor.get(l[3]) ?? 0) + l[7]);
  const autor = [...porAutor.entries()].sort((a, b) => b[1] - a[1])[0];
  if (autor) {
    const escolha: EscolhaTeia = { tipo: "a", nome: autor[0] };
    passos.push({
      texto: t.passos.autor(autor[0], indice.autorPorNome.get(autor[0])?.livros.length ?? 0, autor[1]),
      grupo: grupoDe(escolha, base) ?? undefined,
      abrir: escolha,
    });
  }

  const maior = g.podcasts.reduce((m, p, k) => (p.livros > g.podcasts[m].livros ? k : m), 0);
  passos.push({
    texto: t.passos.podcast(nomeCurto(g.podcasts[maior].nome), g.podcasts[maior].livros, g.podcasts[maior].episodios),
    filtro: maior,
    voa: doPodcast(maior),
  });

  // o Os Sócios, por onde o site começou, e o livro que mais aparece nele
  const socios = g.podcasts.findIndex((p) => p.nome.startsWith("Os Sócios"));
  if (socios >= 0 && socios !== maior) {
    const vezes = new Map<number, number>();
    viz.livrosDoEp.forEach((lista, j) => {
      if (g.eps[j][5] === socios) for (const [i] of lista) vezes.set(i, (vezes.get(i) ?? 0) + 1);
    });
    const preferido = [...vezes.entries()].sort((a, b) => b[1] - a[1])[0];
    passos.push({
      texto:
        t.passos.socios(g.podcasts[socios].livros, g.podcasts[socios].episodios) +
        (preferido ? t.passos.sociosPreferido(g.livros[preferido[0]][2], preferido[1]) : ""),
      filtro: socios,
      voa: doPodcast(socios),
    });
  }

  const episodio = viz.livrosDoEp.reduce((m, lista, j) => (lista.length > viz.livrosDoEp[m].length ? j : m), 0);
  passos.push({
    texto: t.passos.episodio(g.eps[episodio][2], viz.livrosDoEp[episodio].length),
    foco: { tipo: "e", i: episodio },
    abrir: { tipo: "e", i: episodio },
  });

  const ponte = g.livros.reduce(
    (m, l, i) =>
      i !== livro &&
      (m < 0 || bits(l[8]) > bits(g.livros[m][8]) || (bits(l[8]) === bits(g.livros[m][8]) && l[7] > g.livros[m][7]))
        ? i
        : m,
    -1
  );
  if (ponte >= 0)
    passos.push({
      texto: t.passos.ponte(g.livros[ponte][2], bits(g.livros[ponte][8]), g.podcasts.length),
      foco: { tipo: "l", i: ponte },
      abrir: { tipo: "l", i: ponte },
    });

  // convidado, não apresentador: quem cita em dezenas de episódios é da casa
  const convidado = indice.pessoas
    .filter((p) => p.participou.length > 0 && new Set(p.citou.map((c) => c[1])).size <= 30)
    .sort((a, b) => b.citou.length - a.citou.length)[0];
  if (convidado?.citou.length) {
    const escolha: EscolhaTeia = { tipo: "p", i: convidado.i };
    passos.push({
      texto: t.passos.convidado(
        convidado.nome,
        new Set(convidado.citou.map((c) => c[0])).size,
        new Set(convidado.citou.map((c) => c[1])).size
      ),
      grupo: grupoDe(escolha, base) ?? undefined,
      abrir: escolha,
    });
  }

  passos.push({ texto: t.passos.fim });
  return passos;
}

// ------------------------------------------------------------------ busca

type TipoBusca = "tudo" | "l" | "a" | "p" | "e";
const ABAS: TipoBusca[] = ["tudo", "l", "a", "p", "e"];

/** Os 8 melhores resultados. O peso é quanto a coisa aparece na teia; começar
 *  com o termo conta como um empurrão, não como regra. */
function procura(termo: string, tipo: TipoBusca, g: GrafoTeia, indice: Indice): EscolhaTeia[] {
  const q = semAcento(termo.trim());
  if (q.length < 2) return [];
  const achados: { e: EscolhaTeia; peso: number }[] = [];
  const comeca = (k: number) => (k === 0 ? 30 : 0);
  if (tipo === "tudo" || tipo === "l")
    indice.livros.forEach((texto, i) => {
      const k = texto.indexOf(q);
      if (k >= 0) achados.push({ e: { tipo: "l", i }, peso: comeca(k) + g.livros[i][6] * 2 + 5 });
    });
  if (tipo === "tudo" || tipo === "a")
    for (const a of indice.autores) {
      const k = a.chave.indexOf(q);
      // autor de um livro só fica abaixo do próprio livro, que diz mais
      if (k >= 0)
        achados.push({ e: { tipo: "a", nome: a.nome }, peso: comeca(k) + a.citacoes * 2 + (a.livros.length > 1 ? 12 : 0) });
    }
  if (tipo === "tudo" || tipo === "p")
    for (const p of indice.pessoas) {
      const k = p.chave.indexOf(q);
      if (k >= 0)
        achados.push({ e: { tipo: "p", i: p.i }, peso: comeca(k) + p.citou.length * 2 + p.participou.length * 3 + 6 });
    }
  if (tipo === "tudo" || tipo === "e")
    indice.eps.forEach((texto, i) => {
      const k = texto.indexOf(q);
      if (k >= 0) achados.push({ e: { tipo: "e", i }, peso: (k === 0 ? 20 : 0) + 1 });
    });
  return achados.sort((a, b) => b.peso - a.peso).slice(0, 8).map((a) => a.e);
}

function Resultado({ r, g, indice }: { r: EscolhaTeia; g: GrafoTeia; indice: Indice }) {
  const t = useTextos();
  let marca: React.ReactNode = (
    // autor e pessoa não são um ponto: um anel no lugar da bolinha
    <span className="w-2.5 h-2.5 mt-1.5 shrink-0 rounded-full border-[1.5px] border-foreground/70" aria-hidden="true" />
  );
  let titulo = "";
  let linha = "";
  if (r.tipo === "l") {
    const l = g.livros[r.i];
    marca = <Bolinha cor={corDoLivro(g, r.i)} className="mt-1.5" />;
    titulo = l[2];
    linha = `${l[3] || t.livro} · ${t.eps(l[6])}`;
  } else if (r.tipo === "e") {
    const e = g.eps[r.i];
    marca = <Bolinha cor={g.podcasts[e[5]].cor} className="mt-1.5" />;
    titulo = e[2];
    linha = `${t.episodio} · ${nomeCurto(g.podcasts[e[5]].nome)}`;
  } else if (r.tipo === "a") {
    titulo = r.nome;
    linha = `${t.autor} · ${t.livrosNaTeia(indice.autorPorNome.get(r.nome)?.livros.length ?? 0)}`;
  } else if (r.tipo === "p") {
    const p = indice.pessoaPorIndice.get(r.i);
    const livros = new Set(p?.citou.map((c) => c[0])).size;
    titulo = g.pessoas[r.i];
    linha =
      livros > 0
        ? `${t.pessoa} · ${t.citouLivros(livros)}`
        : `${t.pessoa} · ${t.eps(p?.participou.length ?? 0)}`;
  }
  return (
    <>
      {marca}
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-snug truncate">{titulo}</span>
        <span className="block text-xs text-muted truncate">{linha}</span>
      </span>
    </>
  );
}

// ------------------------------------------------------------------ a teia

const BARRA =
  "absolute z-20 left-3 right-3 bottom-3 sm:bottom-4 mx-auto rounded-3xl bg-card/90 backdrop-blur-md border border-border shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)]";
const PILULA = "shrink-0 px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-colors";
const REDONDO =
  "shrink-0 grid place-items-center w-9 h-9 rounded-full text-muted hover:text-foreground hover:bg-card-hover transition-colors";

function Icone({ d, className = "w-4 h-4" }: { d: string; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={d} />
    </svg>
  );
}
const X = "M6 6l12 12M18 6L6 18";

export default function Teia({
  meta,
  idioma = "pt",
  newsletter: comNewsletter = true,
}: {
  meta: MetaTeia;
  idioma?: IdiomaTeia;
  /** Falso esconde o botão da newsletter: a teia em inglês só o mostra quando a lista em inglês existe. */
  newsletter?: boolean;
}) {
  const t = textosTeia(idioma);
  const caixa = useRef<HTMLDivElement>(null);
  const motor = useRef<MotorTeia | null>(null);
  const dados = useRef<Base | null>(null);
  const [base, setBase] = useState<Base | null>(null);
  const [fase, setFase] = useState<"carregando" | "abrindo" | "pronta" | "erro">("carregando");
  const [escolha, setEscolha] = useState<EscolhaTeia | null>(null);
  const [filtro, setFiltro] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const [tipoBusca, setTipoBusca] = useState<TipoBusca>("tudo");
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [tocou, setTocou] = useState(false);
  const [falas, setFalas] = useState<{ i: number; lista: FalaDaTeia[] } | null>(null);
  const fatias = useRef(new Map<number, Promise<Record<string, FalaDaTeia[]>>>());
  // os três modos da barra de baixo
  const [barraDoTempo, setBarraDoTempo] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [tocando, setTocando] = useState(false);
  const [listaAberta, setListaAberta] = useState(false);
  /** Caminho: os livros já escolhidos (0 ou 1); null fora do modo. */
  const [pontas, setPontas] = useState<number[] | null>(null);
  const pontasAgora = useRef<number[] | null>(null);
  const [passeio, setPasseio] = useState<number | null>(null);
  // Os números em volta da teia (components/teia/Paineis) só cabem em tela
  // larga, onde sobra espaço dos dois lados do desenho; o botão os esconde.
  const [largo, setLargo] = useState(false);
  const [paineis, setPaineis] = useState(true);
  // Controle de teste, só com ?ajuste=1 no endereço: o quanto a capa do livro
  // mais citado cresce além das outras (motor.capas). Serve pra escolher o
  // valor de ENFASE_DAS_CAPAS olhando a teia.
  // No celular não cabem os números em volta, e a teia fica bem mais pobre:
  // um aviso sugere a tela grande. Quem dispensa não vê de novo neste aparelho.
  const [avisoDaTela, setAvisoDaTela] = useState(false);
  useEffect(() => {
    try {
      setAvisoDaTela(window.localStorage.getItem("teia-aviso-da-tela") !== "visto");
    } catch {
      // navegação privada pode barrar o localStorage: sem aviso, sem erro
    }
  }, []);
  // A teia cobre a tela inteira e esconde o rodapé, onde mora a inscrição na
  // newsletter: o botão ao lado da busca abre o mesmo formulário num balão.
  const [newsletter, setNewsletter] = useState(false);
  const [ajuste, setAjuste] = useState(false);
  const [enfase, setEnfase] = useState(ENFASE_DAS_CAPAS);
  useEffect(() => setAjuste(new URLSearchParams(window.location.search).has("ajuste")), []);
  useEffect(() => {
    const tela = window.matchMedia(TELA_LARGA);
    const mede = () => setLargo(tela.matches);
    mede();
    tela.addEventListener("change", mede);
    return () => tela.removeEventListener("change", mede);
  }, []);

  // Quanto sobra na coluna da esquerda, entre o painel dos anos e a legenda,
  // pro bloco do que chegou na semana: em quantas fileiras de capas ele cabe.
  const colunaDosPaineis = useRef<HTMLDivElement>(null);
  const legendaNaTela = useRef<HTMLDivElement>(null);
  const [fileiras, setFileiras] = useState(0);

  const realca = useCallback((p: PontoTeia | null) => motor.current?.realca(p), []);

  const escolhe = useCallback((e: EscolhaTeia | null) => {
    const d = dados.current;
    const m = motor.current;
    setEscolha(e);
    setBuscaAberta(false);
    if (e) setTocou(true);
    m?.realca(null);
    if (!d || !m) return;
    const margem = margemDoCartao(caixa.current);
    if (!e) m.foca(null, margem);
    else if (e.tipo === "l" || e.tipo === "e") m.foca(e, margem);
    else {
      const grupo = grupoDe(e, d);
      if (grupo) m.focaGrupo(grupo, margem);
    }
  }, []);

  /** No modo caminho, tocar num livro o escolhe como ponta em vez de abrir o cartão. */
  const toca = useCallback(
    (e: EscolhaTeia | null) => {
      const atuais = pontasAgora.current;
      if (atuais === null) return escolhe(e);
      if (!e || e.tipo !== "l" || atuais.includes(e.i)) return;
      if (atuais.length === 0) {
        pontasAgora.current = [e.i];
        setPontas([e.i]);
        setBuscaAberta(false);
        setBusca("");
        // só marca o livro: com a teia apagada em volta dele não dava pra
        // achar o segundo
        motor.current?.marca(e);
        return;
      }
      pontasAgora.current = null;
      setPontas(null);
      setBusca("");
      motor.current?.marca(null);
      escolhe({ tipo: "c", de: atuais[0], para: e.i });
    },
    [escolhe]
  );

  // Baixa o grafo e monta o desenho. O sigma e o graphology só entram aqui:
  // são ~150 KB que nenhuma outra página precisa carregar.
  useEffect(() => {
    let vivo = true;
    let m: MotorTeia | null = null;
    // a página atrás (rodapé) não rola enquanto a teia ocupa a tela
    document.documentElement.style.overflow = "hidden";
    (async () => {
      try {
        const [resposta, { default: Graph }, { default: Sigma }] = await Promise.all([
          fetch(`${t.arquivos}/grafo.json?v=${meta.versao}`),
          import("graphology"),
          import("sigma"),
        ]);
        if (!resposta.ok) throw new Error(`grafo: ${resposta.status}`);
        const grafo: GrafoTeia = await resposta.json();
        if (!vivo || !caixa.current) return;
        const viz = vizinhanca(grafo);
        const tudo: Base = { grafo, viz, indice: indexa(grafo, viz) };
        const inicial = leEndereco(tudo, t);

        dados.current = tudo;
        setFase("abrindo");
        m = criaMotor({
          Graph,
          Sigma,
          caixa: caixa.current,
          grafo,
          viz,
          semEntrada:
            Boolean(inicial.escolha || inicial.periodo) ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          aoTocar: (p) => toca(p),
          aoTerminarEntrada: () => vivo && setFase("pronta"),
        });
        motor.current = m;
        setBase(tudo);
        if (inicial.escolha) escolhe(inicial.escolha);
        else if (inicial.periodo) {
          setBarraDoTempo(true);
          setPeriodo(inicial.periodo);
          setListaAberta(abreALista(true));
          setTocou(true);
        }
      } catch (erro) {
        console.error(erro);
        if (vivo) setFase("erro");
      }
    })();
    return () => {
      vivo = false;
      m?.mata();
      motor.current = null;
      document.documentElement.style.overflow = "";
    };
  }, [meta.versao, escolhe, toca, t]);

  useEffect(() => {
    motor.current?.filtra(filtro);
  }, [filtro]);

  // O período vai pro motor; fora da animação, a câmera vai até o que sobrou.
  useEffect(() => {
    if (!base) return;
    motor.current?.tempo(
      periodo && { de: periodo.de, ate: periodo.ate },
      tocando
        ? { crescendo: true }
        : { enquadra: listaAberta ? { ...margemDoCartao(caixa.current), cima: 110 } : MARGEM_DO_PERIODO }
    );
    // listaAberta fica de fora: abrir a lista não deve mexer na câmera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, periodo, tocando]);

  // A animação: um mês a cada passo, de ANO_INICIAL até hoje.
  useEffect(() => {
    if (!tocando) return;
    const fim = hoje();
    const relogio = setInterval(() => {
      setPeriodo((atual) => {
        const [ano, mes] = (atual?.ate ?? `${ANO_INICIAL - 1}-12-31`).split("-").map(Number);
        const proximo = mes === 12 ? `${ano + 1}-01-31` : `${ano}-${String(mes + 1).padStart(2, "0")}-31`;
        if (proximo < fim) return { de: INICIO, ate: proximo };
        // chegou a hoje: a teia inteira, sem filtro
        setTocando(false);
        return null;
      });
    }, 90);
    return () => clearInterval(relogio);
  }, [tocando]);

  // O endereço acompanha o que está aberto, sem recarregar a página.
  useEffect(() => {
    if (!base) return;
    const { rota } = t;
    let endereco = rota.base;
    if (escolha) endereco = enderecoDe(escolha, base.grafo, t);
    else if (periodo && !tocando)
      endereco = periodo.dias
        ? `${rota.base}?${rota.dias}=${periodo.dias}`
        : `${rota.base}?${periodo.de === INICIO ? "" : `${rota.desde}=${periodo.de}&`}${rota.ate}=${periodo.ate}`;
    if (endereco !== window.location.pathname + window.location.search)
      window.history.replaceState(null, "", endereco);
  }, [base, escolha, periodo, tocando, t]);

  // As falas de um livro ficam em public/teia/falas, em fatias: baixa só a do
  // livro aberto, uma vez.
  useEffect(() => {
    const g = base?.grafo;
    if (!g || !escolha || escolha.tipo !== "l") return;
    let vivo = true;
    const i = escolha.i;
    const k = i % g.fatias;
    let fatia = fatias.current.get(k);
    if (!fatia) {
      fatia = fetch(`${t.arquivos}/falas/${k}.json?v=${g.versao}`).then((r) => r.json());
      fatias.current.set(k, fatia);
    }
    fatia
      .then((f) => vivo && setFalas({ i, lista: f[i] ?? [] }))
      .catch(() => vivo && setFalas({ i, lista: [] }));
    return () => {
      vivo = false;
    };
  }, [base, escolha, t]);

  // ---------------------------------------------------------------- modos

  const fechaPeriodo = useCallback(() => {
    setBarraDoTempo(false);
    setTocando(false);
    setPeriodo(null);
    setListaAberta(false);
  }, []);
  const fechaCaminho = useCallback(() => {
    pontasAgora.current = null;
    setPontas(null);
    motor.current?.marca(null);
  }, []);

  const passos = useMemo(() => (base ? montaPasseio(base, meta, t) : []), [base, meta, t]);
  const vaiPara = useCallback(
    (n: number | null) => {
      const m = motor.current;
      setPasseio(n);
      if (!m) return;
      const passo = n === null ? null : passos[n];
      setFiltro(passo?.filtro ?? null);
      if (passo?.foco) m.foca(passo.foco, MARGEM_DO_PASSEIO);
      else if (passo?.grupo) m.focaGrupo(passo.grupo, MARGEM_DO_PASSEIO);
      else {
        m.foca(null, MARGEM_DO_PASSEIO);
        if (passo?.voa) m.voaPara(passo.voa, MARGEM_DO_PASSEIO);
        else m.recentra();
      }
    },
    [passos]
  );

  /** Entrar num modo sai dos outros e fecha o cartão. */
  const abre = (modo: "tempo" | "caminho" | "passeio") => {
    escolhe(null);
    setFiltro(null);
    setTocou(true);
    fechaPeriodo();
    fechaCaminho();
    if (modo === "tempo") setBarraDoTempo(true);
    if (modo === "caminho") {
      pontasAgora.current = [];
      setPontas([]);
    }
    if (modo === "passeio") vaiPara(0);
  };

  const escolhePeriodo = (novo: Periodo | null) => {
    setTocando(false);
    escolhe(null);
    setPeriodo(novo);
    setListaAberta(Boolean(novo) && abreALista(paineis));
  };

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      setNewsletter(false);
      if (passeio !== null) vaiPara(null);
      else if (pontasAgora.current !== null) {
        fechaCaminho();
        escolhe(null);
      } else escolhe(null);
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [escolhe, passeio, vaiPara, fechaCaminho]);

  const resultados = useMemo(
    () => (base ? procura(busca, pontas !== null ? "l" : tipoBusca, base.grafo, base.indice) : []),
    [busca, tipoBusca, base, pontas]
  );
  const noPeriodo = useMemo(
    () => (base && periodo ? contaPeriodo(periodo, base.grafo, base.viz) : null),
    [base, periodo]
  );

  const filtra = (novo: number | null) => {
    if (escolha) escolhe(null);
    setFiltro((atual) => (atual === novo ? null : novo));
  };

  // Os números da legenda acompanham o que está aberto: com um livro, em
  // quantos episódios de cada podcast ele foi citado; com um episódio, um
  // autor ou uma pessoa, as citações em cada um; com um período, os livros
  // dele. Sem nada aberto, os livros de cada podcast.
  const recorte = useMemo((): { n: number[]; oQue: string } | null => {
    if (!base) return null;
    const { grafo: g, viz, indice } = base;
    const n = g.podcasts.map(() => 0);
    const doEpisodio = (j: number) => g.eps[j][5];
    if (escolha?.tipo === "l") {
      for (const [j] of viz.epsDoLivro[escolha.i]) n[doEpisodio(j)] += 1;
      return { n, oQue: t.recorte.livro };
    }
    if (escolha?.tipo === "e") {
      n[doEpisodio(escolha.i)] = viz.livrosDoEp[escolha.i].length;
      return { n, oQue: t.recorte.episodio };
    }
    if (escolha?.tipo === "a") {
      for (const i of indice.autorPorNome.get(escolha.nome)?.livros ?? [])
        for (const [j] of viz.epsDoLivro[i]) n[doEpisodio(j)] += 1;
      return { n, oQue: t.recorte.autor };
    }
    if (escolha?.tipo === "p") {
      for (const [, j] of indice.pessoaPorIndice.get(escolha.i)?.citou ?? []) n[doEpisodio(j)] += 1;
      return { n, oQue: t.recorte.pessoa };
    }
    if (!escolha && noPeriodo) return { n: noPeriodo.porPodcast, oQue: t.recorte.periodo };
    return null;
  }, [base, escolha, noPeriodo, t]);

  const maisCitados = useMemo(
    () =>
      base
        ? base.grafo.livros
            .map((l, i) => ({ i, n: l[7] }))
            .sort((a, b) => b.n - a.n)
            .slice(0, 8)
            .map((x) => x.i)
        : [],
    [base]
  );

  const legenda = [
    ...meta.podcasts.map((p, k) => ({
      chave: k,
      nome: nomeCurto(p.nome),
      cor: p.cor,
      n: recorte ? recorte.n[k] : p.livros,
    })),
    // a ponte não é um podcast: com algo aberto, fica sem número
    { chave: -1, nome: t.ponte, cor: COR_PONTE, n: recorte ? 0 : meta.pontes },
  ];

  const autor = base && escolha?.tipo === "a" ? base.indice.autorPorNome.get(escolha.nome) : undefined;
  const pessoa = base && escolha?.tipo === "p" ? base.indice.pessoaPorIndice.get(escolha.i) : undefined;
  const mostraLista = Boolean(periodo && noPeriodo && listaAberta && !tocando && !escolha);
  const cartaoAberto = Boolean(escolha) || mostraLista;
  const pronta = fase === "pronta";
  const livre = pronta && !escolha && passeio === null && pontas === null && !barraDoTempo;
  const passo = passeio === null ? null : passos[passeio];
  // no computador o cartão ocupa a direita: a barra de baixo se centra no que sobra
  // os painéis saem de cena no passeio (a câmera é a atração) e o da direita
  // cede o lugar ao cartão, que abre no mesmo canto
  const comPaineis = pronta && largo && paineis && passeio === null;
  const painelDaDireita = comPaineis && !cartaoAberto;
  const aoLadoDoCartao = cartaoAberto ? "sm:right-[404px]" : painelDaDireita ? "sm:right-[360px]" : "";

  // O bloco do que chegou cabe? Mede o que sobra entre o cartão dos anos (sem
  // o bloco, que mora no pé dele) e a legenda, que fica no pé da tela e muda
  // de altura com o número de podcasts. Título do bloco: ~58 px; cada fileira
  // de capas: ~56 px.
  useEffect(() => {
    if (!comPaineis) return;
    const mede = () => {
      const tela = caixa.current;
      const anos = colunaDosPaineis.current?.firstElementChild as HTMLElement | null;
      const legenda = legendaNaTela.current;
      if (!tela || !anos || !legenda) return;
      const bloco = anos.querySelector<HTMLElement>("[data-recentes]");
      // margem de cima do bloco: mt-4
      const semBloco = anos.offsetHeight - (bloco ? bloco.offsetHeight + 16 : 0);
      const sobra = tela.clientHeight - (76 + semBloco) - (legenda.offsetHeight + 16 + 14);
      setFileiras(sobra >= 58 + 2 * 56 ? 2 : sobra >= 58 + 56 ? 1 : 0);
    };
    mede();
    const olho = new ResizeObserver(mede);
    if (caixa.current) olho.observe(caixa.current);
    if (legendaNaTela.current) olho.observe(legendaNaTela.current);
    return () => olho.disconnect();
  }, [comPaineis]);

  return (
    <Textos.Provider value={t}>
    <div
      data-theme="dark"
      data-teia=""
      className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-clip text-foreground select-none"
      style={{
        background: `radial-gradient(ellipse at 50% 45%, #0d2019 0%, ${FUNDO_TEIA} 62%, #040a07 100%)`,
      }}
    >
      <h1 className="sr-only">{t.titulo}</h1>

      <div ref={caixa} className="absolute inset-0" />

      {fase === "carregando" && (
        <div className="absolute inset-0 grid place-items-center text-center px-8">
          <div>
            <p className="font-serif text-2xl sm:text-3xl font-semibold animate-pulse">{t.montando}</p>
            <p className="text-sm text-muted mt-3 max-w-xs mx-auto leading-relaxed">
              {t.resumo(meta.livros, meta.episodios, meta.citacoes)}
            </p>
          </div>
        </div>
      )}
      {fase === "erro" && (
        <div className="absolute inset-0 grid place-items-center text-center px-8">
          <div>
            <p className="font-serif text-2xl font-semibold">{t.erroTitulo}</p>
            <p className="text-sm text-muted mt-3 max-w-xs mx-auto leading-relaxed">{t.erroTexto}</p>
            {t.verEstantes && (
              <Link href="/#estantes" className={`${CHEIO} mt-5`}>
                {t.verEstantes}
              </Link>
            )}
          </div>
        </div>
      )}

      {base && (
        <>
          {/* Busca: acha livro, autor, pessoa ou episódio, voa até lá e abre o cartão */}
          <div className="absolute z-30 left-3 right-3 top-3 sm:left-4 sm:top-4 sm:right-auto sm:w-[340px]">
            <div className="relative flex gap-2">
            <div className="relative flex-1 min-w-0">
              <svg
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="search"
                value={busca}
                onChange={(ev) => {
                  setBusca(ev.target.value);
                  setBuscaAberta(true);
                  setNewsletter(false);
                }}
                onFocus={() => setBuscaAberta(true)}
                placeholder={pontas !== null ? t.buscarLivro : t.buscar}
                aria-label={t.buscarRotulo}
                // 16px: abaixo disso o iPhone dá zoom na página ao focar
                className="w-full h-11 pl-10 pr-4 rounded-full bg-card/90 backdrop-blur border border-border text-base sm:text-sm placeholder:text-muted outline-none focus:border-accent/60 select-text"
              />
            </div>
              {/* Newsletter: no celular, só o envelope ao lado da busca; em tela
                  maior, com o nome, logo depois do campo. */}
              {comNewsletter && (
                <button
                  type="button"
                  onClick={() => {
                    setBuscaAberta(false);
                    setNewsletter((v) => !v);
                  }}
                  aria-expanded={newsletter}
                  aria-label={t.newsletter.dica}
                  title={t.newsletter.dica}
                  className={`shrink-0 inline-flex items-center justify-center gap-2 h-11 w-11 sm:w-auto sm:px-4 sm:absolute sm:left-full sm:ml-2 sm:top-0 rounded-full backdrop-blur border text-[13px] font-medium whitespace-nowrap transition-colors ${
                    newsletter
                      ? "bg-card-hover border-accent/60 text-foreground"
                      : "bg-card/90 border-border text-foreground/90 hover:bg-card-hover"
                  }`}
                >
                  <Icone d="M4 6h16v12H4zM4 7l8 6 8-6" className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-accent-light" />
                  <span className="hidden sm:inline">{t.newsletter.botao}</span>
                </button>
              )}
            </div>
            {newsletter && comNewsletter && (
              <div className="player-entra relative mt-2 rounded-2xl bg-card/95 backdrop-blur border border-border shadow-2xl p-4 select-text">
                <button
                  type="button"
                  onClick={() => setNewsletter(false)}
                  aria-label={t.newsletter.fechar}
                  className="absolute right-2 top-2 grid place-items-center w-8 h-8 rounded-full text-muted hover:text-foreground hover:bg-card-hover"
                >
                  <Icone d={X} className="w-3.5 h-3.5" />
                </button>
                <Newsletter variante="teia" idioma={idioma} textos={t.newsletter.form} />
              </div>
            )}
            {buscaAberta && busca.trim().length >= 2 && (
              <div className="mt-2 rounded-2xl bg-card/95 backdrop-blur border border-border shadow-2xl overflow-hidden">
                {/* um campo só; as abas restringem a um tipo (no caminho, só livro serve) */}
                {pontas === null && (
                  <div className="flex gap-1 px-2.5 pt-2.5 pb-1.5 overflow-x-auto [scrollbar-width:none]">
                    {ABAS.map((aba) => (
                      <button
                        key={aba}
                        type="button"
                        aria-pressed={tipoBusca === aba}
                        onClick={() => setTipoBusca(aba)}
                        className={`${PILULA} ${
                          tipoBusca === aba
                            ? "bg-accent text-on-accent font-semibold"
                            : "text-muted hover:text-foreground hover:bg-card-hover"
                        }`}
                      >
                        {t.abas[aba]}
                      </button>
                    ))}
                  </div>
                )}
                <ul>
                  {resultados.length === 0 && (
                    <li className="px-4 py-3 text-sm text-muted">{t.nada}</li>
                  )}
                  {resultados.map((r) => (
                    <li key={chaveDe(r)}>
                      <button
                        type="button"
                        onClick={() => {
                          setFiltro(null);
                          if (pontas === null) {
                            fechaPeriodo();
                            if (passeio !== null) setPasseio(null);
                          }
                          setBuscaAberta(false);
                          toca(r);
                        }}
                        className="flex items-start gap-2.5 w-full px-4 py-2.5 text-left hover:bg-card-hover transition-colors"
                      >
                        <Resultado r={r} g={base.grafo} indice={base.indice} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Legenda: cada cor é um podcast, e tocar nela deixa só ele aceso */}
          <div
            ref={legendaNaTela}
            className={`absolute z-20 left-0 right-0 top-[66px] lg:top-auto lg:bottom-4 lg:left-4 lg:right-auto transition-opacity duration-700 ${
              pronta ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="flex lg:flex-col lg:items-start gap-1.5 overflow-x-auto lg:overflow-visible px-3 sm:px-4 lg:px-0 [scrollbar-width:none]">
              {legenda.map((item) => {
                const ativo = filtro === item.chave;
                return (
                  <button
                    key={item.chave}
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => filtra(item.chave)}
                    title={recorte ? (item.n > 0 ? `${t.n(item.n)} ${recorte.oQue}` : undefined) : t.livros(item.n)}
                    className={`shrink-0 inline-flex items-center gap-2 pl-2.5 pr-3 py-1.5 rounded-full border text-xs whitespace-nowrap transition-all ${
                      ativo
                        ? "bg-card-hover border-accent/60 text-foreground"
                        : `bg-card/70 backdrop-blur border-border text-foreground/85 hover:bg-card-hover ${
                            filtro !== null || (recorte && item.n === 0) ? "opacity-40" : ""
                          }`
                    }`}
                  >
                    <Bolinha cor={item.cor} />
                    {item.nome}
                    {recorte ? (
                      // com algo aberto o número é a resposta, então aparece no celular também
                      item.n > 0 && <span className="font-semibold tabular-nums">{t.n(item.n)}</span>
                    ) : (
                      <span className="hidden lg:inline text-muted tabular-nums">{t.n(item.n)}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zoom: no celular é com os dedos; no computador, roda do mouse ou aqui.
              No meio da altura, pra não disputar o pé da tela com a barra. */}
          <div
            className={`absolute z-20 hidden sm:flex flex-col gap-1.5 top-1/2 -translate-y-1/2 transition-[right] duration-300 ${
              cartaoAberto ? "right-[412px]" : painelDaDireita ? "right-[364px]" : "right-4"
            }`}
          >
            {[
              { rotulo: t.aproximar, d: "M12 5v14M5 12h14", acao: () => motor.current?.zoom(1.8) },
              { rotulo: t.afastar, d: "M5 12h14", acao: () => motor.current?.zoom(1 / 1.8) },
              {
                rotulo: t.verInteira,
                d: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
                acao: () => {
                  escolhe(null);
                  setFiltro(null);
                  motor.current?.recentra();
                },
              },
              // só existe onde os painéis cabem
              ...(largo
                ? [
                    {
                      rotulo: paineis ? t.paineis.esconder : t.paineis.mostrar,
                      d: "M5 20V10M12 20V4M19 20v-7",
                      acao: () => setPaineis((v) => !v),
                    },
                  ]
                : []),
            ].map((b) => (
              <button
                key={b.rotulo}
                type="button"
                onClick={b.acao}
                aria-label={b.rotulo}
                title={b.rotulo}
                className="grid place-items-center w-9 h-9 rounded-full bg-card/80 backdrop-blur border border-border text-muted hover:text-foreground hover:bg-card-hover transition-colors"
              >
                <Icone d={b.d} />
              </button>
            ))}
          </div>

          {/* Os números em volta da teia: o acervo por ano à esquerda, os mais
              citados à direita. Os dois acompanham o filtro da legenda. */}
          {comPaineis && (
            <div ref={colunaDosPaineis} className="absolute z-10 left-4 top-[76px] w-[300px]">
              <PainelAnos
                grafo={base.grafo}
                viz={base.viz}
                filtro={filtro}
                t={t}
                periodo={periodo && !tocando ? periodo : null}
                escolheAno={(ano) => {
                  fechaCaminho();
                  setBarraDoTempo(true);
                  setTocou(true);
                  escolhePeriodo({ de: `${ano}-01-01`, ate: `${ano}-12-31` < hoje() ? `${ano}-12-31` : hoje() });
                }}
                className="player-entra"
                rodape={
                  // o que chegou na semana: só se couber entre o gráfico e a legenda
                  fileiras > 0 && (
                <PainelRecentes
                  grafo={base.grafo}
                  viz={base.viz}
                  filtro={filtro}
                  t={t}
                  fileiras={fileiras}
                  abre={(e) => {
                    setFiltro(null);
                    if (pontas === null) fechaPeriodo();
                    toca(e);
                  }}
                  realca={realca}
                  verTodos={(dias) => {
                    fechaCaminho();
                    setFiltro(null);
                    setBarraDoTempo(true);
                    setTocou(true);
                    escolhePeriodo(ultimosDias(dias));
                  }}
                />
                  )
                }
              />
            </div>
          )}
          {painelDaDireita && (
            <PainelRankings
              grafo={base.grafo}
              viz={base.viz}
              filtro={filtro}
              // na animação o período muda 10 vezes por segundo: o ranking espera ela parar
              periodo={periodo && !tocando ? periodo : null}
              nomeDoPeriodo={periodo ? nomeDoPeriodo(periodo, t) : undefined}
              t={t}
              abre={(e) => {
                // como na busca: abrir um ponto solta o filtro da legenda
                setFiltro(null);
                if (pontas === null) fechaPeriodo();
                toca(e);
              }}
              realca={realca}
              className="player-entra absolute z-20 right-4 top-4 w-[332px] max-h-[calc(100%-2rem)]"
            />
          )}

          {ajuste && (
            <label className="absolute z-30 left-1/2 -translate-x-1/2 top-3 flex items-center gap-3 px-4 py-2 rounded-full bg-card/90 backdrop-blur border border-border text-xs">
              {t.ajusteCapas}
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={enfase}
                onChange={(ev) => {
                  const nova = Number(ev.target.value);
                  setEnfase(nova);
                  motor.current?.capas(nova);
                }}
                className="w-40 accent-[var(--color-accent)]"
              />
              <span className="w-8 font-mono tabular-nums">{enfase.toFixed(2)}</span>
            </label>
          )}

          {/* Enquanto ninguém tocou em nada: o que é isto e o que fazer */}
          {livre && (
            <div className="absolute z-10 inset-x-0 bottom-[68px] sm:bottom-[76px] flex flex-col items-center gap-2 px-3 pointer-events-none">
              {/* só em tela estreita, até a pessoa dispensar */}
              {avisoDaTela && (
                <p className="player-entra sm:hidden pointer-events-auto flex items-center gap-2 max-w-full pl-3.5 pr-1.5 py-1.5 rounded-2xl bg-card/90 backdrop-blur border border-border text-xs leading-snug text-foreground/85">
                  <Icone d="M4 5h16v11H4zM9 20h6M12 16v4" className="w-4 h-4 shrink-0 text-accent-light" />
                  <span>{t.telaGrande}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAvisoDaTela(false);
                      try {
                        window.localStorage.setItem("teia-aviso-da-tela", "visto");
                      } catch {
                        // sem localStorage o aviso volta na próxima visita
                      }
                    }}
                    aria-label={t.fecharAviso}
                    className="shrink-0 grid place-items-center w-7 h-7 rounded-full text-muted hover:text-foreground hover:bg-card-hover"
                  >
                    <Icone d={X} className="w-3.5 h-3.5" />
                  </button>
                </p>
              )}
              {!tocou && (
                <p className="player-entra w-fit max-w-[88%] px-4 py-2 rounded-full bg-card/80 backdrop-blur border border-border text-xs text-foreground/85 text-center">
                  {t.dica} <span className="text-muted">{t.dicaToque}</span>
                </p>
              )}
            </div>
          )}

          {/* A barra de baixo: os três jeitos de olhar a teia além de tocar nela */}
          {livre && (
            <div className={`${BARRA} player-entra flex items-center justify-center gap-1 p-1.5 w-fit`}>
              {[
                {
                  nome: t.periodo,
                  dica: t.periodoDica,
                  d: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
                  acao: () => abre("tempo"),
                },
                {
                  nome: t.caminho,
                  dica: t.caminhoDica,
                  d: "M6 18a2 2 0 100-4 2 2 0 000 4zM18 10a2 2 0 100-4 2 2 0 000 4zM8 16c5 0 3-8 8-8",
                  acao: () => abre("caminho"),
                },
                {
                  nome: t.passeio,
                  dica: t.passeioDica,
                  d: "M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5 5-2z",
                  acao: () => abre("passeio"),
                },
              ].map((b) => (
                <button
                  key={b.nome}
                  type="button"
                  onClick={b.acao}
                  title={b.dica}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-[13px] font-medium text-foreground/90 hover:bg-card-hover transition-colors"
                >
                  <Icone d={b.d} className="w-4 h-4 text-accent-light" />
                  {b.nome}
                </button>
              ))}
            </div>
          )}

          {/* Período: atalhos, datas à mão e a animação da teia crescendo */}
          {barraDoTempo && !escolha && (
            <div className={`${BARRA} ${aoLadoDoCartao} player-entra max-w-[760px] lg:left-[176px] px-2 py-2 select-text`}>
              {/* no celular as datas descem pra uma segunda linha */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (tocando) return setTocando(false);
                    // recomeça do início, a não ser que tenha parado no meio
                    setListaAberta(false);
                    if (!(periodo && periodo.de === INICIO && !periodo.dias)) setPeriodo({ de: INICIO, ate: `${ANO_INICIAL - 1}-12-31` });
                    setTocando(true);
                  }}
                  aria-label={tocando ? t.pausar : t.verCrescer}
                  title={tocando ? t.pausar : t.verCrescer}
                  className="shrink-0 grid place-items-center w-9 h-9 rounded-full bg-accent hover:bg-accent-hover text-on-accent transition-colors"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d={tocando ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z"} />
                  </svg>
                </button>
                <div className="flex items-center gap-1 min-w-0 flex-1 sm:flex-none overflow-x-auto [scrollbar-width:none]">
                  {t.atalhos.map((a) => (
                    <button
                      key={a.dias}
                      type="button"
                      aria-pressed={periodo?.dias === a.dias}
                      onClick={() => escolhePeriodo(ultimosDias(a.dias))}
                      className={`${PILULA} ${
                        periodo?.dias === a.dias && !tocando
                          ? "bg-card-hover border border-accent/60 text-foreground"
                          : "border border-transparent text-foreground/85 hover:bg-card-hover"
                      }`}
                    >
                      {a.nome}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={!periodo}
                    onClick={() => escolhePeriodo(null)}
                    className={`${PILULA} ${
                      !periodo ? "bg-card-hover border border-accent/60 text-foreground" : "border border-transparent text-foreground/85 hover:bg-card-hover"
                    }`}
                  >
                    {t.tudo}
                  </button>
                </div>
                {/* as datas são as de lançamento do episódio */}
                <div className="order-3 sm:order-none w-full sm:w-auto flex items-center gap-2 px-1 sm:px-0">
                  <label className="shrink-0 flex items-center gap-1.5 sm:pl-2 text-xs text-muted">
                    {t.de}
                    <input
                      type="date"
                      value={periodo && periodo.de !== INICIO && !tocando ? periodo.de : ""}
                      max={hoje()}
                      onChange={(ev) =>
                        escolhePeriodo(
                          ev.target.value || periodo
                            ? { de: ev.target.value || INICIO, ate: periodo?.ate ?? hoje() }
                            : null
                        )
                      }
                      className="h-8 px-2 rounded-lg bg-background/60 border border-border text-foreground text-xs outline-none focus:border-accent/60"
                    />
                  </label>
                  <label className="shrink-0 flex items-center gap-1.5 text-xs text-muted">
                    {t.ate}
                    <input
                      type="date"
                      value={periodo && !tocando ? periodo.ate : ""}
                      max={hoje()}
                      onChange={(ev) =>
                        escolhePeriodo({ de: periodo?.de ?? INICIO, ate: ev.target.value || hoje() })
                      }
                      className="h-8 px-2 rounded-lg bg-background/60 border border-border text-foreground text-xs outline-none focus:border-accent/60"
                    />
                  </label>
                </div>
                <button type="button" onClick={fechaPeriodo} aria-label={t.fecharPeriodo} className={`${REDONDO} ml-auto order-2 sm:order-none`}>
                  <Icone d={X} />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 px-2 pt-1.5 text-xs">
                <p className="text-muted min-w-0 truncate" aria-live="polite">
                  {tocando && periodo ? (
                    <span className="font-serif text-base text-foreground mr-2 tabular-nums">{t.mes(periodo.ate)}</span>
                  ) : null}
                  {!periodo
                    ? t.teiaInteira
                    : noPeriodo && noPeriodo.eps > 0
                      ? `${t.livros(noPeriodo.livros.size)} ${t.em} ${t.eps(noPeriodo.eps)}${tocando ? "" : ` ${nomeDoPeriodo(periodo, t)}`}`
                      : t.nenhumEpisodio}
                </p>
                {periodo && !tocando && noPeriodo && noPeriodo.eps > 0 && (
                  <button
                    type="button"
                    onClick={() => setListaAberta((aberta) => !aberta)}
                    className="shrink-0 text-accent-light hover:underline"
                  >
                    {listaAberta ? t.esconderLista : t.verLista}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Caminho: escolher dois livros, tocando neles ou pela busca */}
          {pontas !== null && (
            <div className={`${BARRA} ${aoLadoDoCartao} player-entra max-w-[640px] pl-4 pr-2 pt-2 pb-2.5`}>
              <div className="flex items-center gap-3">
                <Icone d="M6 18a2 2 0 100-4 2 2 0 000 4zM18 10a2 2 0 100-4 2 2 0 000 4zM8 16c5 0 3-8 8-8" className="w-5 h-5 shrink-0 text-accent-light" />
                <p className="min-w-0 flex-1 text-[13px] leading-snug">
                  {pontas.length === 0 ? (
                    <>
                      <span className="font-semibold">{t.caminhoPergunta}</span>{" "}
                      <span className="text-muted">{t.caminhoPrimeiro}</span>
                    </>
                  ) : (
                    <>
                      {t.caminhoDe} <span className="font-semibold">{base.grafo.livros[pontas[0]][2]}</span>{" "}
                      {t.caminhoAte} <span className="text-muted">{t.caminhoSegundo}</span>
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    fechaCaminho();
                    escolhe(null);
                  }}
                  aria-label={t.sairDoCaminho}
                  className={REDONDO}
                >
                  <Icone d={X} />
                </button>
              </div>
              {/* atalhos: os livros mais citados, pra ninguém ter que caçar um ponto */}
              <div className="flex gap-1.5 mt-2 pr-2 overflow-x-auto [scrollbar-width:none]">
                {maisCitados
                  .filter((i) => !pontas.includes(i))
                  .slice(0, 6)
                  .map((i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => toca({ tipo: "l", i })}
                      onMouseEnter={() => realca({ tipo: "l", i })}
                      onMouseLeave={() => realca(null)}
                      className="shrink-0 flex items-center gap-2 pl-1 pr-3 py-1 rounded-full border border-border bg-background/50 hover:bg-card-hover text-xs transition-colors"
                    >
                      <MiniCapa grafo={base.grafo} i={i} className="w-5 rounded-[2px]" />
                      <span className="max-w-[9.5rem] truncate">{base.grafo.livros[i][2]}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Passeio: a câmera vai de destaque em destaque, com uma frase em cada */}
          {passo && passeio !== null && (
            <div key={passeio} className={`${BARRA} player-entra max-w-[520px] overflow-hidden select-text`}>
              {/* a barra enche em 9 s e passa pra próxima parada (app/globals.css) */}
              {passeio < passos.length - 1 && (
                <div className="h-0.5 bg-border">
                  <div className="teia-passo h-full bg-accent" onAnimationEnd={() => vaiPara(passeio + 1)} />
                </div>
              )}
              <div className="px-5 pt-4 pb-3">
                <p className="font-serif text-[17px] leading-snug">{passo.texto}</p>
                <div className="flex items-center gap-2 mt-3.5">
                  <span className="text-xs text-muted tabular-nums mr-auto">
                    {t.passoDe(passeio + 1, passos.length)}
                  </span>
                  {passo.abrir && (
                    <button
                      type="button"
                      onClick={() => {
                        const alvo = passo.abrir!;
                        setPasseio(null);
                        setFiltro(null);
                        escolhe(alvo);
                      }}
                      className={`${PILULA} border border-border hover:bg-card-hover`}
                    >
                      {t.abrir}
                    </button>
                  )}
                  <button type="button" onClick={() => vaiPara(null)} className={`${PILULA} text-muted hover:text-foreground`}>
                    {t.sair}
                  </button>
                  {passeio < passos.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => vaiPara(passeio + 1)}
                      className={`${PILULA} bg-accent hover:bg-accent-hover text-on-accent font-semibold`}
                    >
                      {t.proximo}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => vaiPara(null)}
                      className={`${PILULA} bg-accent hover:bg-accent-hover text-on-accent font-semibold`}
                    >
                      {t.explorar}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {cartaoAberto && (
            <aside
              key={escolha ? chaveDe(escolha) : "periodo"}
              aria-label={t.aberto}
              className="player-entra absolute z-30 inset-x-0 bottom-0 max-h-[56%] sm:inset-x-auto sm:right-4 sm:top-4 sm:bottom-4 sm:max-h-none sm:w-[380px] flex flex-col bg-card/95 backdrop-blur-md border border-border rounded-t-3xl sm:rounded-3xl shadow-[0_20px_60px_-10px_rgba(0,0,0,0.7)] select-text"
            >
              <button
                type="button"
                onClick={() => (escolha ? escolhe(null) : setListaAberta(false))}
                aria-label={t.fechar}
                className="absolute z-10 right-3 top-3 grid place-items-center w-8 h-8 rounded-full bg-card-hover/80 text-muted hover:text-foreground"
              >
                <Icone d={X} />
              </button>
              <div className="overflow-y-auto overscroll-contain p-5 pr-12 sm:pr-5 sm:pt-12">
                {escolha?.tipo === "l" && (
                  <CartaoLivro
                    grafo={base.grafo}
                    viz={base.viz}
                    i={escolha.i}
                    falas={falas?.i === escolha.i ? falas.lista : null}
                    escolhe={escolhe}
                    realca={realca}
                  />
                )}
                {escolha?.tipo === "e" && (
                  <CartaoEpisodio grafo={base.grafo} viz={base.viz} j={escolha.i} escolhe={escolhe} realca={realca} />
                )}
                {escolha?.tipo === "c" && (
                  <CartaoCaminho
                    grafo={base.grafo}
                    viz={base.viz}
                    de={escolha.de}
                    para={escolha.para}
                    escolhe={escolhe}
                    realca={realca}
                  />
                )}
                {autor && <CartaoAutor grafo={base.grafo} autor={autor} escolhe={escolhe} realca={realca} />}
                {pessoa && <CartaoPessoa grafo={base.grafo} pessoa={pessoa} escolhe={escolhe} realca={realca} />}
                {!escolha && mostraLista && periodo && noPeriodo && (
                  <CartaoPeriodo
                    grafo={base.grafo}
                    periodo={periodo}
                    livros={noPeriodo.livros}
                    eps={noPeriodo.eps}
                    escolhe={escolhe}
                    realca={realca}
                  />
                )}
              </div>
            </aside>
          )}
        </>
      )}
    </div>
    </Textos.Provider>
  );
}
