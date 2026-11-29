"use client";

import { useMemo, useState } from "react";
import type { Vizinhanca } from "@/components/teia/motor";
import { COR_PONTE, bits, urlDaCapa, type EscolhaTeia, type GrafoTeia, type PontoTeia } from "@/lib/teiaComum";
import type { TextosTeia } from "@/lib/teiaTextos";

/**
 * Os números em volta da teia, só em tela larga (sobra espaço dos dois lados
 * do desenho): à direita, os mais citados (livros, autores e convidados); à
 * esquerda, o tamanho do acervo e as citações por ano.
 *
 * Os dois acompanham o filtro da legenda: com um podcast aceso, contam só o
 * que saiu dele. "Mais citado" segue a régua dos rankings do site: citação do
 * autor no próprio podcast não conta (`grafo.casa`).
 *
 * Desenho: uma medida só por gráfico, numa cor só (`bg-chart`, a cor de
 * gráfico do tema; com um podcast aceso, a cor dele). Quem identifica a linha
 * é a capa e o nome, em cor de texto; o número fica na ponta.
 */

/** null = tudo; -1 = só os livros em mais de um podcast; senão, o índice do podcast. */
type Filtro = number | null;

const CAIXA = "rounded-3xl bg-card/75 backdrop-blur-md border border-border shadow-[0_16px_40px_-16px_rgba(0,0,0,0.7)]";
const ROTULO = "text-[11px] font-semibold uppercase tracking-widest text-muted";

/** Em quantos episódios o livro conta, dentro do filtro. */
function contaDoLivro(g: GrafoTeia, viz: Vizinhanca, filtro: Filtro) {
  return (i: number) => {
    const l = g.livros[i];
    if (filtro === null) return l[7];
    if (filtro === -1) return bits(l[8]) > 1 ? l[7] : 0;
    // o livro do apresentador não conta no podcast dele
    if ((g.casa?.[i] ?? 0) & (1 << filtro)) return 0;
    let n = 0;
    for (const [j] of viz.epsDoLivro[i]) if (g.eps[j][5] === filtro) n += 1;
    return n;
  };
}

function corDoFiltro(g: GrafoTeia, filtro: Filtro) {
  if (filtro === null) return undefined;
  return filtro === -1 ? COR_PONTE : g.podcasts[filtro].cor;
}

/** "The Tim Ferriss Show" vira "Tim Ferriss", como na legenda. */
const nomeCurto = (nome: string) => nome.replace(/^The /, "").replace(/ (Podcast|Show)$/, "");

// ------------------------------------------------------------------ rankings

type Aba = "l" | "a" | "p";
interface Linha {
  chave: string;
  nome: string;
  detalhe?: string;
  n: number;
  abre: EscolhaTeia;
  /** Livro: a capa ao lado do nome, e o mouse o marca na teia. */
  livro?: number;
}
const QUANTOS = 10;

function ranking(g: GrafoTeia, viz: Vizinhanca, filtro: Filtro, aba: Aba): Linha[] {
  const conta = contaDoLivro(g, viz, filtro);
  if (aba === "l")
    return g.livros
      .map((l, i) => ({ i, n: conta(i) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, QUANTOS)
      .map(({ i, n }) => ({
        chave: `l${i}`,
        nome: g.livros[i][2],
        detalhe: g.livros[i][3] || undefined,
        n,
        abre: { tipo: "l", i },
        livro: i,
      }));

  if (aba === "a") {
    const porAutor = new Map<string, number>();
    g.livros.forEach((l, i) => {
      if (!l[3]) return;
      const n = conta(i);
      if (n > 0) porAutor.set(l[3], (porAutor.get(l[3]) ?? 0) + n);
    });
    return [...porAutor.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, QUANTOS)
      .map(([nome, n]) => ({ chave: `a${nome}`, nome, n, abre: { tipo: "a", nome } }));
  }

  // Convidado, não apresentador: quem cita em dezenas de episódios é da casa
  // (a mesma régua do passeio). Conta os livros diferentes que a pessoa citou.
  const convidados = new Set<number>();
  for (const e of g.eps) for (const quem of e[7]) convidados.add(quem);
  const livros = new Map<number, Set<number>>();
  const episodios = new Map<number, Set<number>>();
  viz.epsDoLivro.forEach((lista, i) => {
    for (const [j, , quem] of lista) {
      if (quem < 0 || !convidados.has(quem)) continue;
      if (!episodios.has(quem)) episodios.set(quem, new Set());
      episodios.get(quem)!.add(j);
      if (filtro !== null && filtro >= 0 && g.eps[j][5] !== filtro) continue;
      if (filtro === -1 && bits(g.livros[i][8]) < 2) continue;
      if (!livros.has(quem)) livros.set(quem, new Set());
      livros.get(quem)!.add(i);
    }
  });
  return [...livros.entries()]
    .filter(([quem]) => (episodios.get(quem)?.size ?? 0) <= 30)
    .map(([quem, s]) => ({ quem, n: s.size }))
    .sort((a, b) => b.n - a.n)
    .slice(0, QUANTOS)
    .map(({ quem, n }) => ({ chave: `p${quem}`, nome: g.pessoas[quem], n, abre: { tipo: "p", i: quem } }));
}

export function PainelRankings({
  grafo,
  viz,
  filtro,
  t,
  abre,
  realca,
  className = "",
}: {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  filtro: Filtro;
  t: TextosTeia;
  abre: (e: EscolhaTeia) => void;
  realca: (p: PontoTeia | null) => void;
  className?: string;
}) {
  const [aba, setAba] = useState<Aba>("l");
  const linhas = useMemo(() => ranking(grafo, viz, filtro, aba), [grafo, viz, filtro, aba]);
  const maior = linhas[0]?.n ?? 1;
  const cor = corDoFiltro(grafo, filtro);
  const recorte =
    filtro === null ? "" : filtro === -1 ? ` · ${t.paineis.nasPontes}` : ` · ${t.paineis.em(nomeCurto(grafo.podcasts[filtro].nome))}`;

  return (
    <section className={`${CAIXA} flex flex-col p-4 ${className}`} aria-label={t.paineis.maisCitados}>
      <h2 className={ROTULO}>{t.paineis.maisCitados}</h2>
      <div className="flex gap-1 mt-2.5" role="tablist">
        {(["l", "a", "p"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={aba === k}
            onClick={() => setAba(k)}
            className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-colors ${
              aba === k ? "bg-accent text-on-accent font-semibold" : "text-muted hover:text-foreground hover:bg-card-hover"
            }`}
          >
            {t.paineis.abas[k]}
          </button>
        ))}
      </div>
      {/* o que o número é: sem isto a barra não diz nada */}
      <p className="text-[11px] text-muted leading-snug mt-2.5">
        {t.paineis.medida[aba]}
        {recorte}
      </p>

      <ol className="mt-1.5 min-h-0 overflow-y-auto overscroll-contain -mx-2">
        {linhas.length === 0 && <li className="px-2 py-3 text-sm text-muted">{t.paineis.vazio}</li>}
        {linhas.map((linha, k) => {
          const capa = linha.livro === undefined ? null : urlDaCapa(grafo.livros[linha.livro][5]);
          return (
            <li key={linha.chave}>
              <button
                type="button"
                onClick={() => abre(linha.abre)}
                onMouseEnter={() => linha.livro !== undefined && realca({ tipo: "l", i: linha.livro })}
                onMouseLeave={() => realca(null)}
                className="group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left hover:bg-card-hover/70 transition-colors"
              >
                <span className="w-4 shrink-0 text-[11px] text-muted tabular-nums text-right">{k + 1}</span>
                {linha.livro !== undefined && (
                  <span className="relative block w-6 aspect-[2/3] shrink-0 rounded-[2px] overflow-hidden bg-card-hover">
                    {capa && <img src={capa} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-tight group-hover:text-accent-light transition-colors">
                      {linha.nome}
                    </span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums">{t.n(linha.n)}</span>
                  </span>
                  {/* a barra: nasce reta na esquerda e arredonda na ponta */}
                  <span className="block h-1 mt-1.5 rounded-r-full bg-border/60">
                    <span
                      className={`block h-full rounded-r-full ${cor ? "" : "bg-chart"}`}
                      style={{ width: `${Math.max(3, (linha.n / maior) * 100)}%`, background: cor }}
                    />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ------------------------------------------------------------------ o acervo por ano

/** A animação do período começa aqui também: antes disso há 4 episódios. */
const PRIMEIRO_ANO = 2015;

export function PainelAnos({
  grafo,
  viz,
  filtro,
  t,
  escolheAno,
  className = "",
}: {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  filtro: Filtro;
  t: TextosTeia;
  /** Tocar numa coluna deixa na teia só aquele ano. */
  escolheAno: (ano: number) => void;
  className?: string;
}) {
  const [sobre, setSobre] = useState<number | null>(null);

  const { anos, livros, eps, citacoes } = useMemo(() => {
    const porAno = new Map<number, { citacoes: number; eps: number }>();
    const livros = new Set<number>();
    let eps = 0;
    let citacoes = 0;
    grafo.eps.forEach((e, j) => {
      if (filtro !== null && filtro >= 0 && e[5] !== filtro) return;
      let n = 0;
      for (const [i] of viz.livrosDoEp[j]) {
        if (filtro === -1 && bits(grafo.livros[i][8]) < 2) continue;
        n += 1;
        livros.add(i);
      }
      if (n === 0) return;
      eps += 1;
      citacoes += n;
      const ano = Number(String(e[6] || "").slice(0, 4));
      if (ano < PRIMEIRO_ANO) return;
      const a = porAno.get(ano) ?? { citacoes: 0, eps: 0 };
      a.citacoes += n;
      a.eps += 1;
      porAno.set(ano, a);
    });
    const ultimo = new Date().getFullYear();
    const anos = [];
    for (let ano = PRIMEIRO_ANO; ano <= ultimo; ano++) anos.push({ ano, ...(porAno.get(ano) ?? { citacoes: 0, eps: 0 }) });
    return { anos, livros: livros.size, eps, citacoes };
  }, [grafo, viz, filtro]);

  const maior = Math.max(1, ...anos.map((a) => a.citacoes));
  const pico = anos.reduce((m, a) => (a.citacoes > m.citacoes ? a : m), anos[0]);
  const cor = corDoFiltro(grafo, filtro);
  const emFoco = sobre === null ? null : anos.find((a) => a.ano === sobre);

  return (
    <section className={`${CAIXA} p-4 ${className}`} aria-label={t.paineis.porAno}>
      {/* o tamanho do que está aceso: números, não gráfico */}
      <dl className="grid grid-cols-3 gap-2">
        {[
          [livros, t.paineis.livros],
          [eps, t.paineis.episodios],
          [citacoes, t.paineis.citacoes],
        ].map(([n, nome]) => (
          <div key={nome as string}>
            <dd className="font-serif text-xl font-semibold leading-none tabular-nums">{t.n(n as number)}</dd>
            <dt className="text-[11px] text-muted mt-1">{nome}</dt>
          </div>
        ))}
      </dl>

      <h2 className={`${ROTULO} mt-5`}>{t.paineis.porAno}</h2>
      {/* a linha de leitura: o ano sob o mouse, ou o que o gráfico faz */}
      <p className="text-[11px] text-muted leading-snug mt-1.5 h-4 truncate" aria-live="polite">
        {emFoco ? t.paineis.doAno(emFoco.ano, emFoco.citacoes, emFoco.eps) : t.paineis.porAnoDica}
      </p>
      <div className="flex items-end gap-[2px] h-[88px] mt-2 border-b border-border" onMouseLeave={() => setSobre(null)}>
        {anos.map((a) => (
          // o alvo é a faixa inteira do ano, não só a coluna
          <button
            key={a.ano}
            type="button"
            onClick={() => a.citacoes > 0 && escolheAno(a.ano)}
            onMouseEnter={() => setSobre(a.ano)}
            onFocus={() => setSobre(a.ano)}
            onBlur={() => setSobre(null)}
            aria-label={t.paineis.doAno(a.ano, a.citacoes, a.eps)}
            className="group relative flex-1 h-full flex items-end justify-center"
          >
            {/* só o pico leva o número: um em cada coluna ninguém lê */}
            {a.ano === pico.ano && a.citacoes > 0 && sobre === null && (
              <span
                className="absolute left-1/2 -translate-x-1/2 text-[10px] text-muted tabular-nums whitespace-nowrap"
                style={{ bottom: `calc(${(a.citacoes / maior) * 82}% + 3px)` }}
              >
                {t.n(a.citacoes)}
              </span>
            )}
            <span
              className={`block w-full max-w-[20px] rounded-t-[4px] transition-opacity ${cor ? "" : "bg-chart"} ${
                sobre !== null && sobre !== a.ano ? "opacity-40" : ""
              }`}
              style={{ height: a.citacoes > 0 ? `${Math.max(2, (a.citacoes / maior) * 82)}%` : 0, background: cor }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1">
        {anos.map((a, k) => (
          <span key={a.ano} className="flex-1 text-center text-[10px] text-muted tabular-nums">
            {/* um ano sim, um não: os doze não cabem lado a lado */}
            {(anos.length - 1 - k) % 2 === 0 ? `’${String(a.ano).slice(2)}` : ""}
          </span>
        ))}
      </div>
    </section>
  );
}
