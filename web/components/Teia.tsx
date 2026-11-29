"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Compartilhar from "@/components/Compartilhar";
import {
  criaMotor,
  vizinhanca,
  type GrupoTeia,
  type Margem,
  type MotorTeia,
  type Vizinhanca,
} from "@/components/teia/motor";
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
 */

const numero = (n: number) => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;

/** Na legenda e nos cartões cabe pouco: "The Tim Ferriss Show" vira "Tim Ferriss". */
function nomeCurto(nome: string) {
  return nome.replace(/^The /, "").replace(/ (Podcast|Show)$/, "");
}

function dataCurta(data: string | 0) {
  if (!data) return null;
  return new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

const linkMinuto = (video: string, seg: number) => `https://www.youtube.com/watch?v=${video}&t=${seg}s`;

/** Espaço que o cartão cobre: o motor desvia o foco dele. */
function margemDoCartao(caixa: HTMLElement | null): Margem {
  if (window.matchMedia("(min-width: 640px)").matches) return { direita: 400, baixo: 0, cima: 60 };
  return { direita: 0, baixo: (caixa?.clientHeight ?? 600) * 0.56, cima: 104 };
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

const ATALHOS = [
  { dias: 7, nome: "7 dias" },
  { dias: 30, nome: "30 dias" },
  { dias: 365, nome: "12 meses" },
];

function dia(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const hoje = () => dia(new Date());
function ultimosDias(dias: number): Periodo {
  const de = new Date();
  de.setDate(de.getDate() - dias);
  return { de: dia(de), ate: hoje(), dias };
}

/** "2021-03-31" → "mar. de 2021", o mostrador da animação. */
function mesPorExtenso(data: string) {
  return new Date(`${data.slice(0, 7)}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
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
function enderecoDe(e: EscolhaTeia, g: GrafoTeia) {
  if (e.tipo === "l") return `/teia/livro/${g.livros[e.i][4]}`;
  if (e.tipo === "e") return `/teia/episodio/${g.eps[e.i][3]}`;
  if (e.tipo === "p") return `/teia/pessoa/${slugify(g.pessoas[e.i])}`;
  if (e.tipo === "c") return `/teia?caminho=${g.livros[e.de][4]}~${g.livros[e.para][4]}`;
  return `/teia?autor=${encodeURIComponent((e as { nome: string }).nome)}`;
}

/** O que o endereço pede pra abrir: um ponto, um grupo ou um período. */
function leEndereco({ grafo: g, indice }: Base): { escolha: EscolhaTeia | null; periodo: Periodo | null } {
  const q = new URLSearchParams(window.location.search);
  const [, , tipo, slugDoCaminho] = window.location.pathname.split("/");
  const slug = slugDoCaminho ? decodeURIComponent(slugDoCaminho) : null;
  const livro = tipo === "livro" ? slug : q.get("livro");
  const episodio = tipo === "episodio" ? slug : q.get("episodio");
  const pessoa = tipo === "pessoa" ? slug : q.get("pessoa");
  const autor = q.get("autor");
  const caminho = q.get("caminho")?.split("~");
  const acha = (s: string) => g.livros.findIndex((l) => l[4] === s);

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
  const dias = Number(q.get("dias"));
  const data = /^\d{4}-\d{2}-\d{2}$/;
  if (dias > 0 && dias <= 3660) periodo = ultimosDias(Math.round(dias));
  else if (data.test(q.get("desde") ?? "") || data.test(q.get("ate") ?? ""))
    periodo = { de: q.get("desde") || INICIO, ate: q.get("ate") || hoje() };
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
  children: React.ReactNode;
  /** O endereço desta vista: tem cartão de WhatsApp próprio (app/teia/[tipo]/[slug]). */
  caminho: string;
  titulo: string;
}) {
  return (
    <div className="flex items-center gap-2 mt-4">
      {children}
      <Compartilhar caminho={caminho} titulo={titulo} rotulo="Compartilhar esta vista da teia" />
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
  const l = grafo.livros[i];
  const capa = urlDaCapa(l[5]);
  const podcasts = grafo.podcasts.filter((_, k) => l[8] & (1 << k));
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
          <p className={ROTULO}>Livro</p>
          <h2 className="font-serif text-xl font-semibold leading-tight mt-1">{l[2]}</h2>
          {l[3] !== 0 && (
            <button
              type="button"
              onClick={() => escolhe({ tipo: "a", nome: l[3] as string })}
              title="Ver os livros deste autor na teia"
              className="text-sm text-muted hover:text-accent-light underline decoration-border underline-offset-4 mt-1 text-left transition-colors"
            >
              {l[3]}
            </button>
          )}
          <p className="text-xs text-muted mt-2.5 leading-relaxed">
            <span className="font-semibold text-foreground">{plural(l[6], "episódio", "episódios")}</span>
            {podcasts.length > 1 && ` · ${podcasts.length} podcasts`}
          </p>
          {l[7] > 0 ? (
            <p
              className="text-xs text-muted mt-1 leading-relaxed"
              title="Lugar entre os livros da teia, pelo número de episódios em que foi citado. Citação do autor no próprio podcast não conta."
            >
              <span className="font-semibold text-accent-light">{numero(lugar[i])}º</span> de{" "}
              {numero(grafo.livros.length)} livros mais citados
              {empate[i] > 0 && `, empatado com ${numero(empate[i])}`}
              {l[7] < l[6] && ` (contam os ${numero(l[7])} de fora do podcast do autor)`}
            </p>
          ) : (
            <p className="text-xs text-muted mt-1 leading-relaxed">
              Fora do ranking: só foi citado no podcast do próprio autor
            </p>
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
      <Acoes caminho={enderecoDe({ tipo: "l", i }, grafo)} titulo={`${l[2]} na teia do Podlibris`}>
        <a
          href={linkAmazon({ titulo: l[2], autor: l[3] || null })}
          target="_blank"
          rel="noopener noreferrer sponsored"
          className={`${CHEIO} flex-1`}
        >
          Comprar na Amazon
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 17L17 7M9 7h8v8" />
          </svg>
        </a>
      </Acoes>
      <Link href={`/livro/${l[4]}`} className={`${VAZADO} w-full mt-2`}>
        Abrir a página do livro
      </Link>

      {!falas && <p className="text-sm text-muted mt-6">Buscando as falas…</p>}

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
              rotulo="Ouvir"
            />
          </figcaption>
        </figure>
      )}

      {juntos.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>Citados nas mesmas conversas</h3>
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
          <h3 className={TITULO_LISTA}>{destaque ? "Outras citações" : "O que disseram"}</h3>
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
            <Link href={`/livro/${l[4]}`} className="block text-sm text-accent-light hover:underline mt-3">
              Ver as {numero(resto.length + 1)} citações na página do livro
            </Link>
          )}
        </>
      )}
    </>
  );
}

function CartaoEpisodio({ grafo, viz, j, escolhe, realca }: PropsCartao & { viz: Vizinhanca; j: number }) {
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
        {dataCurta(e[6]) && <span className="font-normal normal-case tracking-normal">· {dataCurta(e[6])}</span>}
      </p>
      <h2 className="font-serif text-lg font-semibold leading-snug mt-1.5">{e[2]}</h2>
      {e[7].length > 0 && (
        <p className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted mt-1.5">
          {e[7].map((quem) => (
            <button
              key={quem}
              type="button"
              onClick={() => escolhe({ tipo: "p", i: quem })}
              title="Ver o que esta pessoa citou na teia"
              className="hover:text-accent-light underline decoration-border underline-offset-4 transition-colors"
            >
              {grafo.pessoas[quem]}
            </button>
          ))}
        </p>
      )}

      <Acoes caminho={enderecoDe({ tipo: "e", i: j }, grafo)} titulo={`${e[2]} na teia do Podlibris`}>
        <Link href={`/episodio/${e[3]}`} className={`${CHEIO} flex-1`}>
          Abrir a página do episódio
        </Link>
      </Acoes>

      <h3 className={TITULO_LISTA}>{plural(livros.length, "livro citado", "livros citados")}</h3>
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
  const livros = useMemo(
    () => [...autor.livros].sort((a, b) => grafo.livros[b][6] - grafo.livros[a][6]),
    [autor, grafo]
  );
  return (
    <>
      <p className={ROTULO}>Autor</p>
      <h2 className="font-serif text-2xl font-semibold leading-tight mt-1">{autor.nome}</h2>
      <p className="text-sm text-muted mt-3">
        <span className="font-semibold text-foreground">{plural(livros.length, "livro", "livros")}</span> na
        teia, com {plural(autor.citacoes, "citação", "citações")} somadas.
      </p>
      <Acoes
        caminho={enderecoDe({ tipo: "a", nome: autor.nome }, grafo)}
        titulo={`Os livros de ${autor.nome} na teia do Podlibris`}
      >
        <Link href={`/busca?q=${encodeURIComponent(autor.nome)}`} className={`${CHEIO} flex-1`}>
          Buscar no site
        </Link>
      </Acoes>

      <h3 className={TITULO_LISTA}>Os livros</h3>
      <ul className="mt-1">
        {livros.slice(0, MAX_LINHAS).map((i) => (
          <LinhaLivro
            key={i}
            grafo={grafo}
            i={i}
            detalhe={plural(grafo.livros[i][6], "episódio", "episódios")}
            escolhe={escolhe}
            realca={realca}
          />
        ))}
      </ul>
    </>
  );
}

function CartaoPessoa({ grafo, pessoa, escolhe, realca }: PropsCartao & { pessoa: Pessoa }) {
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
      <p className={ROTULO}>Pessoa</p>
      <h2 className="font-serif text-2xl font-semibold leading-tight mt-1">{pessoa.nome}</h2>
      <p className="text-sm text-muted mt-3 leading-relaxed">
        {livros > 0 ? (
          <>
            Citou <span className="font-semibold text-foreground">{plural(livros, "livro", "livros")}</span> em{" "}
            {plural(epsComCitacao, "episódio", "episódios")}.
          </>
        ) : (
          "Não citou livro nos episódios da teia."
        )}
        {pessoa.participou.length > 0 &&
          ` Participou de ${plural(pessoa.participou.length, "episódio", "episódios")} como convidado.`}
      </p>
      <Acoes caminho={enderecoDe({ tipo: "p", i: pessoa.i }, grafo)} titulo={`A teia de ${pessoa.nome} no Podlibris`}>
        <Link href={hrefPessoa(pessoa.nome)} className={`${CHEIO} flex-1`}>
          Abrir a página de {pessoa.nome.split(" ")[0]}
        </Link>
      </Acoes>

      {citou.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>O que citou</h3>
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
              Ver as {numero(citou.length)} citações na página de {pessoa.nome}
            </Link>
          )}
        </>
      )}

      {citou.length === 0 && pessoa.participou.length > 0 && (
        <>
          <h3 className={TITULO_LISTA}>Episódios de que participou</h3>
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
  const passos = useMemo(() => caminhoEntre(de, para, viz), [de, para, viz]);
  const minuto = (livro: number, ep: number) => viz.livrosDoEp[ep].find(([i]) => i === livro)?.[1] ?? -1;
  const saltos = passos ? (passos.length - 1) / 2 : 0;

  return (
    <>
      <p className={ROTULO}>Caminho</p>
      <h2 className="font-serif text-xl font-semibold leading-tight mt-1">
        De {grafo.livros[de][2]} a {grafo.livros[para][2]}
      </h2>
      {!passos ? (
        <p className="text-sm text-muted mt-3 leading-relaxed">
          Não há caminho: os dois estão em ilhas separadas da teia. Nenhuma sequência de episódios liga um ao
          outro.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted mt-3 leading-relaxed">
            {saltos === 0
              ? "É o mesmo livro."
              : saltos === 1
                ? "Foram citados no mesmo episódio."
                : `${saltos} episódios de distância: cada episódio abaixo cita o livro de cima e o de baixo.`}
          </p>
          <Acoes
            caminho={enderecoDe({ tipo: "c", de, para }, grafo)}
            titulo={`De ${grafo.livros[de][2]} a ${grafo.livros[para][2]}, na teia do Podlibris`}
          >
            <button type="button" onClick={() => escolhe({ tipo: "c", de: para, para: de })} className={`${VAZADO} flex-1`}>
              Inverter o caminho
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

/** O que cai num período: os episódios lançados nele e os livros que citaram. */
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
      livros.set(i, (livros.get(i) ?? 0) + 1);
      porPodcast[e[5]].add(i);
    }
  });
  return { eps, livros, porPodcast: porPodcast.map((s) => s.size) };
}

function nomeDoPeriodo(p: Periodo) {
  if (p.dias) return p.dias === 365 ? "nos últimos 12 meses" : `nos últimos ${p.dias} dias`;
  const de = p.de === INICIO ? null : dataCurta(p.de);
  return de ? `de ${de} a ${dataCurta(p.ate)}` : `até ${dataCurta(p.ate)}`;
}

function CartaoPeriodo({
  grafo,
  periodo,
  livros,
  eps,
  escolhe,
  realca,
}: PropsCartao & { periodo: Periodo; livros: Map<number, number>; eps: number }) {
  // os mais citados no período primeiro; no empate, os mais citados da teia
  const lista = useMemo(
    () => [...livros.entries()].sort((a, b) => b[1] - a[1] || grafo.livros[b[0]][6] - grafo.livros[a[0]][6]),
    [livros, grafo]
  );
  return (
    <>
      <p className={ROTULO}>Período</p>
      <h2 className="font-serif text-xl font-semibold leading-tight mt-1">
        {plural(lista.length, "livro citado", "livros citados")} {nomeDoPeriodo(periodo)}
      </h2>
      <p className="text-sm text-muted mt-3">
        Em {plural(eps, "episódio lançado", "episódios lançados")} no período.
      </p>
      <ul className="mt-4">
        {lista.slice(0, 80).map(([i, vezes]) => (
          <LinhaLivro
            key={i}
            grafo={grafo}
            i={i}
            detalhe={`${grafo.livros[i][3] || "Livro"}${vezes > 1 ? ` · ${vezes} episódios no período` : ""}`}
            escolhe={escolhe}
            realca={realca}
          />
        ))}
      </ul>
      {lista.length > 80 && <p className="text-xs text-muted mt-3">E mais {numero(lista.length - 80)} na teia.</p>}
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
function montaPasseio(base: Base, meta: MetaTeia): Passo[] {
  const { grafo: g, viz, indice } = base;
  const doPodcast = (k: number) =>
    g.eps.flatMap((e, j): PontoTeia[] => (e[5] === k ? [{ tipo: "e", i: j }] : []));
  const passos: Passo[] = [
    {
      texto: `Cada ponto é um livro ou um episódio. Cada fio, uma citação: ${numero(meta.citacoes)} ao todo, em ${meta.podcasts.length} podcasts.`,
    },
  ];

  const livro = g.livros.reduce((m, l, i) => (l[7] > g.livros[m][7] ? i : m), 0);
  passos.push({
    texto: `O livro mais citado: ${g.livros[livro][2]}, em ${g.livros[livro][6]} episódios de ${bits(g.livros[livro][8])} podcasts.`,
    foco: { tipo: "l", i: livro },
    abrir: { tipo: "l", i: livro },
  });

  const porAutor = new Map<string, number>();
  for (const l of g.livros) if (l[3]) porAutor.set(l[3], (porAutor.get(l[3]) ?? 0) + l[7]);
  const autor = [...porAutor.entries()].sort((a, b) => b[1] - a[1])[0];
  if (autor) {
    const escolha: EscolhaTeia = { tipo: "a", nome: autor[0] };
    passos.push({
      texto: `O autor mais citado: ${autor[0]}, com ${plural(indice.autorPorNome.get(autor[0])?.livros.length ?? 0, "livro", "livros")} na teia e ${numero(autor[1])} citações.`,
      grupo: grupoDe(escolha, base) ?? undefined,
      abrir: escolha,
    });
  }

  const maior = g.podcasts.reduce((m, p, k) => (p.livros > g.podcasts[m].livros ? k : m), 0);
  passos.push({
    texto: `Cada cor é um podcast. O que mais cita é o ${nomeCurto(g.podcasts[maior].nome)}: ${numero(g.podcasts[maior].livros)} livros em ${numero(g.podcasts[maior].episodios)} episódios.`,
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
        `E esta nuvem é o Os Sócios: ${numero(g.podcasts[socios].livros)} livros em ${numero(g.podcasts[socios].episodios)} episódios.` +
        (preferido ? ` O mais citado por lá: ${g.livros[preferido[0]][2]}, em ${preferido[1]} episódios.` : ""),
      filtro: socios,
      voa: doPodcast(socios),
    });
  }

  const episodio = viz.livrosDoEp.reduce((m, lista, j) => (lista.length > viz.livrosDoEp[m].length ? j : m), 0);
  passos.push({
    texto: `O episódio com mais livros: ${g.eps[episodio][2]}, com ${viz.livrosDoEp[episodio].length} numa conversa só.`,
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
      texto: `Os pontos dourados são pontes: livros citados em mais de um podcast. A maior é ${g.livros[ponte][2]}, que aparece em ${bits(g.livros[ponte][8])} dos ${g.podcasts.length}.`,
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
      texto: `O convidado que mais citou: ${convidado.nome}, com ${new Set(convidado.citou.map((c) => c[0])).size} livros em ${new Set(convidado.citou.map((c) => c[1])).size} episódios.`,
      grupo: grupoDe(escolha, base) ?? undefined,
      abrir: escolha,
    });
  }

  passos.push({ texto: "Agora é com você: aproxime, toque num ponto ou busque um livro, um autor ou uma pessoa." });
  return passos;
}

// ------------------------------------------------------------------ busca

type TipoBusca = "tudo" | "l" | "a" | "p" | "e";
const ABAS: { tipo: TipoBusca; nome: string }[] = [
  { tipo: "tudo", nome: "Tudo" },
  { tipo: "l", nome: "Livros" },
  { tipo: "a", nome: "Autores" },
  { tipo: "p", nome: "Pessoas" },
  { tipo: "e", nome: "Episódios" },
];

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
    linha = `${l[3] || "Livro"} · ${plural(l[6], "episódio", "episódios")}`;
  } else if (r.tipo === "e") {
    const e = g.eps[r.i];
    marca = <Bolinha cor={g.podcasts[e[5]].cor} className="mt-1.5" />;
    titulo = e[2];
    linha = `Episódio · ${nomeCurto(g.podcasts[e[5]].nome)}`;
  } else if (r.tipo === "a") {
    titulo = r.nome;
    linha = `Autor · ${plural(indice.autorPorNome.get(r.nome)?.livros.length ?? 0, "livro", "livros")} na teia`;
  } else if (r.tipo === "p") {
    const p = indice.pessoaPorIndice.get(r.i);
    const livros = new Set(p?.citou.map((c) => c[0])).size;
    titulo = g.pessoas[r.i];
    linha =
      livros > 0
        ? `Pessoa · citou ${plural(livros, "livro", "livros")}`
        : `Pessoa · ${plural(p?.participou.length ?? 0, "episódio", "episódios")}`;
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

export default function Teia({ meta }: { meta: MetaTeia }) {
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
          fetch(`/teia/grafo.json?v=${meta.versao}`),
          import("graphology"),
          import("sigma"),
        ]);
        if (!resposta.ok) throw new Error(`grafo: ${resposta.status}`);
        const grafo: GrafoTeia = await resposta.json();
        if (!vivo || !caixa.current) return;
        const viz = vizinhanca(grafo);
        const tudo: Base = { grafo, viz, indice: indexa(grafo, viz) };
        const inicial = leEndereco(tudo);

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
          setListaAberta(window.matchMedia("(min-width: 640px)").matches);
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
  }, [meta.versao, escolhe, toca]);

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
    let endereco = "/teia";
    if (escolha) endereco = enderecoDe(escolha, base.grafo);
    else if (periodo && !tocando)
      endereco = periodo.dias
        ? `/teia?dias=${periodo.dias}`
        : `/teia?${periodo.de === INICIO ? "" : `desde=${periodo.de}&`}ate=${periodo.ate}`;
    if (endereco !== window.location.pathname + window.location.search)
      window.history.replaceState(null, "", endereco);
  }, [base, escolha, periodo, tocando]);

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
      fatia = fetch(`/teia/falas/${k}.json?v=${g.versao}`).then((r) => r.json());
      fatias.current.set(k, fatia);
    }
    fatia
      .then((f) => vivo && setFalas({ i, lista: f[i] ?? [] }))
      .catch(() => vivo && setFalas({ i, lista: [] }));
    return () => {
      vivo = false;
    };
  }, [base, escolha]);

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

  const passos = useMemo(() => (base ? montaPasseio(base, meta) : []), [base, meta]);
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
    // no computador a lista já abre ao lado; no celular ela cobriria a teia
    setListaAberta(Boolean(novo) && window.matchMedia("(min-width: 640px)").matches);
  };

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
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
      return { n, oQue: "episódios deste podcast que citaram o livro" };
    }
    if (escolha?.tipo === "e") {
      n[doEpisodio(escolha.i)] = viz.livrosDoEp[escolha.i].length;
      return { n, oQue: "livros citados no episódio" };
    }
    if (escolha?.tipo === "a") {
      for (const i of indice.autorPorNome.get(escolha.nome)?.livros ?? [])
        for (const [j] of viz.epsDoLivro[i]) n[doEpisodio(j)] += 1;
      return { n, oQue: "citações do autor neste podcast" };
    }
    if (escolha?.tipo === "p") {
      for (const [, j] of indice.pessoaPorIndice.get(escolha.i)?.citou ?? []) n[doEpisodio(j)] += 1;
      return { n, oQue: "citações da pessoa neste podcast" };
    }
    if (!escolha && noPeriodo) return { n: noPeriodo.porPodcast, oQue: "livros citados neste podcast no período" };
    return null;
  }, [base, escolha, noPeriodo]);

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
    { chave: -1, nome: "Em mais de um podcast", cor: COR_PONTE, n: recorte ? 0 : meta.pontes },
  ];

  const autor = base && escolha?.tipo === "a" ? base.indice.autorPorNome.get(escolha.nome) : undefined;
  const pessoa = base && escolha?.tipo === "p" ? base.indice.pessoaPorIndice.get(escolha.i) : undefined;
  const mostraLista = Boolean(periodo && noPeriodo && listaAberta && !tocando && !escolha);
  const cartaoAberto = Boolean(escolha) || mostraLista;
  const pronta = fase === "pronta";
  const livre = pronta && !escolha && passeio === null && pontas === null && !barraDoTempo;
  const passo = passeio === null ? null : passos[passeio];
  // no computador o cartão ocupa a direita: a barra de baixo se centra no que sobra
  const aoLadoDoCartao = cartaoAberto ? "sm:right-[404px]" : "";

  return (
    <div
      data-theme="dark"
      data-teia=""
      className="fixed inset-x-0 bottom-0 top-14 z-40 overflow-clip text-foreground select-none"
      style={{
        background: `radial-gradient(ellipse at 50% 45%, #0d2019 0%, ${FUNDO_TEIA} 62%, #040a07 100%)`,
      }}
    >
      <h1 className="sr-only">A teia do Podlibris: livros e episódios ligados por citações</h1>

      <div ref={caixa} className="absolute inset-0" />

      {fase === "carregando" && (
        <div className="absolute inset-0 grid place-items-center text-center px-8">
          <div>
            <p className="font-serif text-2xl sm:text-3xl font-semibold animate-pulse">Montando a teia…</p>
            <p className="text-sm text-muted mt-3 max-w-xs mx-auto leading-relaxed">
              {numero(meta.livros)} livros e {numero(meta.episodios)} episódios, ligados por{" "}
              {numero(meta.citacoes)} citações.
            </p>
          </div>
        </div>
      )}
      {fase === "erro" && (
        <div className="absolute inset-0 grid place-items-center text-center px-8">
          <div>
            <p className="font-serif text-2xl font-semibold">A teia não abriu neste aparelho.</p>
            <p className="text-sm text-muted mt-3 max-w-xs mx-auto leading-relaxed">
              Ela precisa de WebGL, que este navegador não liberou. Os mesmos livros estão nas estantes.
            </p>
            <Link href="/#estantes" className={`${CHEIO} mt-5`}>
              Ver as estantes
            </Link>
          </div>
        </div>
      )}

      {base && (
        <>
          {/* Busca: acha livro, autor, pessoa ou episódio, voa até lá e abre o cartão */}
          <div className="absolute z-30 left-3 right-3 top-3 sm:left-4 sm:top-4 sm:right-auto sm:w-[340px]">
            <div className="relative">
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
                }}
                onFocus={() => setBuscaAberta(true)}
                placeholder={pontas !== null ? "Buscar um livro pro caminho" : "Buscar livro, autor, pessoa ou episódio"}
                aria-label="Buscar na teia"
                // 16px: abaixo disso o iPhone dá zoom na página ao focar
                className="w-full h-11 pl-10 pr-4 rounded-full bg-card/90 backdrop-blur border border-border text-base sm:text-sm placeholder:text-muted outline-none focus:border-accent/60 select-text"
              />
            </div>
            {buscaAberta && busca.trim().length >= 2 && (
              <div className="mt-2 rounded-2xl bg-card/95 backdrop-blur border border-border shadow-2xl overflow-hidden">
                {/* um campo só; as abas restringem a um tipo (no caminho, só livro serve) */}
                {pontas === null && (
                  <div className="flex gap-1 px-2.5 pt-2.5 pb-1.5 overflow-x-auto [scrollbar-width:none]">
                    {ABAS.map((aba) => (
                      <button
                        key={aba.tipo}
                        type="button"
                        aria-pressed={tipoBusca === aba.tipo}
                        onClick={() => setTipoBusca(aba.tipo)}
                        className={`${PILULA} ${
                          tipoBusca === aba.tipo
                            ? "bg-accent text-on-accent font-semibold"
                            : "text-muted hover:text-foreground hover:bg-card-hover"
                        }`}
                      >
                        {aba.nome}
                      </button>
                    ))}
                  </div>
                )}
                <ul>
                  {resultados.length === 0 && (
                    <li className="px-4 py-3 text-sm text-muted">Nada na teia com esse nome.</li>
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
                    title={recorte ? (item.n > 0 ? `${numero(item.n)} ${recorte.oQue}` : undefined) : `${numero(item.n)} livros`}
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
                      item.n > 0 && <span className="font-semibold tabular-nums">{numero(item.n)}</span>
                    ) : (
                      <span className="hidden lg:inline text-muted tabular-nums">{numero(item.n)}</span>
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
              cartaoAberto ? "right-[412px]" : "right-4"
            }`}
          >
            {[
              { rotulo: "Aproximar", d: "M12 5v14M5 12h14", acao: () => motor.current?.zoom(1.8) },
              { rotulo: "Afastar", d: "M5 12h14", acao: () => motor.current?.zoom(1 / 1.8) },
              {
                rotulo: "Ver a teia inteira",
                d: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
                acao: () => {
                  escolhe(null);
                  setFiltro(null);
                  motor.current?.recentra();
                },
              },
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

          {/* Enquanto ninguém tocou em nada: o que é isto e o que fazer */}
          {livre && !tocou && (
            <p className="player-entra absolute z-10 inset-x-0 bottom-[68px] sm:bottom-[76px] mx-auto w-fit max-w-[88%] px-4 py-2 rounded-full bg-card/80 backdrop-blur border border-border text-xs text-foreground/85 text-center pointer-events-none">
              Cada ponto é um livro ou episódio; cada fio, uma citação.{" "}
              <span className="text-muted">Aproxime e toque num ponto.</span>
            </p>
          )}

          {/* A barra de baixo: os três jeitos de olhar a teia além de tocar nela */}
          {livre && (
            <div className={`${BARRA} player-entra flex items-center justify-center gap-1 p-1.5 w-fit`}>
              {[
                {
                  nome: "Período",
                  dica: "Só o que foi citado num período, ou a teia crescendo ano a ano",
                  d: "M12 7v5l3 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
                  acao: () => abre("tempo"),
                },
                {
                  nome: "Caminho",
                  dica: "O caminho mais curto entre dois livros",
                  d: "M6 18a2 2 0 100-4 2 2 0 000 4zM18 10a2 2 0 100-4 2 2 0 000 4zM8 16c5 0 3-8 8-8",
                  acao: () => abre("caminho"),
                },
                {
                  nome: "Passeio",
                  dica: "Um passeio guiado pelos destaques da teia",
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
                  aria-label={tocando ? "Pausar" : "Ver a teia crescer desde o começo"}
                  title={tocando ? "Pausar" : "Ver a teia crescer desde o começo"}
                  className="shrink-0 grid place-items-center w-9 h-9 rounded-full bg-accent hover:bg-accent-hover text-on-accent transition-colors"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d={tocando ? "M7 5h4v14H7zM13 5h4v14h-4z" : "M8 5v14l11-7z"} />
                  </svg>
                </button>
                <div className="flex items-center gap-1 min-w-0 flex-1 sm:flex-none overflow-x-auto [scrollbar-width:none]">
                  {ATALHOS.map((a) => (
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
                    Tudo
                  </button>
                </div>
                {/* as datas são as de lançamento do episódio */}
                <div className="order-3 sm:order-none w-full sm:w-auto flex items-center gap-2 px-1 sm:px-0">
                  <label className="shrink-0 flex items-center gap-1.5 sm:pl-2 text-xs text-muted">
                    de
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
                    até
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
                <button type="button" onClick={fechaPeriodo} aria-label="Fechar o período" className={`${REDONDO} ml-auto order-2 sm:order-none`}>
                  <Icone d={X} />
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 px-2 pt-1.5 text-xs">
                <p className="text-muted min-w-0 truncate" aria-live="polite">
                  {tocando && periodo ? (
                    <span className="font-serif text-base text-foreground mr-2 tabular-nums">{mesPorExtenso(periodo.ate)}</span>
                  ) : null}
                  {!periodo
                    ? "A teia inteira. Escolha um período ou aperte o play pra vê-la crescer."
                    : noPeriodo && noPeriodo.eps > 0
                      ? `${plural(noPeriodo.livros.size, "livro", "livros")} em ${plural(noPeriodo.eps, "episódio", "episódios")}${tocando ? "" : ` ${nomeDoPeriodo(periodo)}`}`
                      : "Nenhum episódio lançado nesse período."}
                </p>
                {periodo && !tocando && noPeriodo && noPeriodo.eps > 0 && (
                  <button
                    type="button"
                    onClick={() => setListaAberta((aberta) => !aberta)}
                    className="shrink-0 text-accent-light hover:underline"
                  >
                    {listaAberta ? "Esconder a lista" : "Ver a lista"}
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
                      <span className="font-semibold">Que episódios ligam dois livros?</span>{" "}
                      <span className="text-muted">Escolha o primeiro: toque nele, busque ou pegue um daqui.</span>
                    </>
                  ) : (
                    <>
                      De <span className="font-semibold">{base.grafo.livros[pontas[0]][2]}</span> até…{" "}
                      <span className="text-muted">toque em outro livro, busque ou pegue um daqui.</span>
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    fechaCaminho();
                    escolhe(null);
                  }}
                  aria-label="Sair do caminho"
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
                    {passeio + 1} de {passos.length}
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
                      Abrir
                    </button>
                  )}
                  <button type="button" onClick={() => vaiPara(null)} className={`${PILULA} text-muted hover:text-foreground`}>
                    Sair
                  </button>
                  {passeio < passos.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => vaiPara(passeio + 1)}
                      className={`${PILULA} bg-accent hover:bg-accent-hover text-on-accent font-semibold`}
                    >
                      Próximo →
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => vaiPara(null)}
                      className={`${PILULA} bg-accent hover:bg-accent-hover text-on-accent font-semibold`}
                    >
                      Explorar
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {cartaoAberto && (
            <aside
              key={escolha ? chaveDe(escolha) : "periodo"}
              aria-label="O que está aberto na teia"
              className="player-entra absolute z-30 inset-x-0 bottom-0 max-h-[56%] sm:inset-x-auto sm:right-4 sm:top-4 sm:bottom-4 sm:max-h-none sm:w-[380px] flex flex-col bg-card/95 backdrop-blur-md border border-border rounded-t-3xl sm:rounded-3xl shadow-[0_20px_60px_-10px_rgba(0,0,0,0.7)] select-text"
            >
              <button
                type="button"
                onClick={() => (escolha ? escolhe(null) : setListaAberta(false))}
                aria-label="Fechar"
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
  );
}
