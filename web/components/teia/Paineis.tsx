"use client";

import { useMemo, useState } from "react";
import type { Vizinhanca } from "@/components/teia/motor";
import { COR_PONTE, bits, urlDaCapa, type EscolhaTeia, type GrafoTeia, type PontoTeia } from "@/lib/teiaComum";
import type { TextosTeia } from "@/lib/teiaTextos";

/**
 * Os números em volta da teia, só em tela larga (sobra espaço dos dois lados
 * do desenho): à direita, os mais citados (livros e autores) e quem mais cita; à
 * esquerda, o tamanho do acervo, as citações por ano e, se couber, os livros
 * que chegaram na última semana.
 *
 * Os dois acompanham o filtro da legenda: com um podcast aceso, contam só o
 * que saiu dele. O ranking acompanha também o período: com 2021 escolhido, é
 * o ranking de 2021, e o gráfico por ano apaga os anos de fora. "Mais citado" segue a régua dos rankings do site: citação do
 * autor no próprio podcast não conta (`grafo.casa`).
 *
 * Desenho: uma medida só por gráfico, numa cor só (`bg-chart`, a cor de
 * gráfico do tema; com um podcast aceso, a cor dele). Quem identifica a linha
 * é a capa e o nome, em cor de texto; o número fica na ponta.
 */

/** null = tudo; -1 = só os livros em mais de um podcast; senão, o índice do podcast. */
type Filtro = number | null;
/** Datas de lançamento do episódio, "AAAA-MM-DD"; null = desde sempre. */
type Periodo = { de: string; ate: string } | null;

/** O episódio foi lançado dentro do período? */
function dentroDe(g: GrafoTeia, periodo: Periodo) {
  return (j: number) => {
    if (!periodo) return true;
    const data = String(g.eps[j][6] || "");
    return data >= periodo.de && data <= periodo.ate;
  };
}

const CAIXA = "rounded-3xl bg-card/75 backdrop-blur-md border border-border shadow-[0_16px_40px_-16px_rgba(0,0,0,0.7)]";
const ROTULO = "text-[11px] font-semibold uppercase tracking-widest text-muted";

/** Em quantos episódios o livro conta, dentro do filtro e do período. */
function contaDoLivro(g: GrafoTeia, viz: Vizinhanca, filtro: Filtro, periodo: Periodo) {
  const dentro = dentroDe(g, periodo);
  return (i: number) => {
    const l = g.livros[i];
    if (filtro === -1 && bits(l[8]) < 2) return 0;
    // sem recorte, a conta já vem pronta do build
    if (!periodo && (filtro === null || filtro === -1)) return l[7];
    const casa = g.casa?.[i] ?? 0;
    let n = 0;
    for (const [j] of viz.epsDoLivro[i]) {
      const p = g.eps[j][5];
      // o livro do apresentador não conta no podcast dele
      if ((filtro !== null && filtro >= 0 && p !== filtro) || casa & (1 << p) || !dentro(j)) continue;
      n += 1;
    }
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

function ranking(g: GrafoTeia, viz: Vizinhanca, filtro: Filtro, periodo: Periodo, aba: Aba): Linha[] {
  const conta = contaDoLivro(g, viz, filtro, periodo);
  const dentro = dentroDe(g, periodo);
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

  // Pessoas: quem citou, apresentador incluído (pedido do Paulo em 29/11/2026:
  // o Bruno Perini e o Tim Ferriss têm que aparecer aqui; os rankings do resto
  // do site seguem sem os apresentadores). Conta os livros diferentes que a
  // pessoa citou.
  const livros = new Map<number, Set<number>>();
  viz.epsDoLivro.forEach((lista, i) => {
    for (const [j, , quem] of lista) {
      if (quem < 0) continue;
      if (filtro !== null && filtro >= 0 && g.eps[j][5] !== filtro) continue;
      if (filtro === -1 && bits(g.livros[i][8]) < 2) continue;
      if (!dentro(j)) continue;
      if (!livros.has(quem)) livros.set(quem, new Set());
      livros.get(quem)!.add(i);
    }
  });
  return [...livros.entries()]
    .map(([quem, s]) => ({ quem, n: s.size }))
    .sort((a, b) => b.n - a.n)
    .slice(0, QUANTOS)
    .map(({ quem, n }) => ({ chave: `p${quem}`, nome: g.pessoas[quem], n, abre: { tipo: "p", i: quem } }));
}

/**
 * Quantas citações do recorte não têm quem citou. A transcrição não identifica
 * quem fala, e a extração só preenche o nome quando a conversa deixa claro
 * (pipeline/transform/claude.py: "um null é melhor que um nome errado"); numa
 * conversa a três, costuma ficar tudo sem nome. São ~4% do acervo, mas numa
 * semana podem ser um episódio inteiro, e sem este aviso o ranking de pessoas
 * parece ter esquecido alguém. Devolve a conta por podcast: sem o nome de
 * quem falou, o que dá pra dizer é em que programa foi.
 */
function semQuemCitou(g: GrafoTeia, viz: Vizinhanca, filtro: Filtro, periodo: Periodo) {
  const dentro = dentroDe(g, periodo);
  const porPodcast = g.podcasts.map(() => 0);
  viz.epsDoLivro.forEach((lista, i) => {
    if (filtro === -1 && bits(g.livros[i][8]) < 2) return;
    for (const [j, , quem] of lista)
      if (quem < 0 && (filtro === null || filtro < 0 || g.eps[j][5] === filtro) && dentro(j))
        porPodcast[g.eps[j][5]] += 1;
  });
  return porPodcast
    .map((n, k) => ({ k, n }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
}

export function PainelRankings({
  grafo,
  viz,
  filtro,
  periodo = null,
  nomeDoPeriodo,
  t,
  abre,
  realca,
  className = "",
}: {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  filtro: Filtro;
  /** Com um período escolhido, o ranking é o dele. */
  periodo?: Periodo;
  /** "nos últimos 7 dias", "de 1 de jan. a 31 de dez. de 2021": vai na linha que explica o número. */
  nomeDoPeriodo?: string;
  t: TextosTeia;
  abre: (e: EscolhaTeia) => void;
  realca: (p: PontoTeia | null) => void;
  className?: string;
}) {
  const [aba, setAba] = useState<Aba>("l");
  const linhas = useMemo(() => ranking(grafo, viz, filtro, periodo, aba), [grafo, viz, filtro, periodo, aba]);
  const maior = linhas[0]?.n ?? 1;
  const semNome = useMemo(
    () => (aba === "p" ? semQuemCitou(grafo, viz, filtro, periodo) : []),
    [grafo, viz, filtro, periodo, aba]
  );
  const cor = corDoFiltro(grafo, filtro);
  const recorte =
    (filtro === null ? "" : filtro === -1 ? ` · ${t.paineis.nasPontes}` : ` · ${t.paineis.em(nomeCurto(grafo.podcasts[filtro].nome))}`) +
    (periodo && nomeDoPeriodo ? ` · ${nomeDoPeriodo}` : "");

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
      {semNome.length > 0 && (
        <div className="shrink-0 mt-2 pt-2.5 border-t border-border">
          <p className="text-[11px] text-muted leading-snug">
            {t.paineis.semQuemCitou(semNome.reduce((soma, x) => soma + x.n, 0))}
          </p>
          {/* pelo menos o programa em que foi */}
          <ul className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
            {semNome.map(({ k, n }) => (
              <li key={k} className="flex items-center gap-1.5 text-[11px] text-foreground/85">
                <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: grafo.podcasts[k].cor }} />
                {nomeCurto(grafo.podcasts[k].nome)}
                <span className="font-semibold tabular-nums">{t.n(n)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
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
  rodape,
  periodo = null,
  className = "",
}: {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  filtro: Filtro;
  t: TextosTeia;
  /** Tocar numa coluna deixa na teia só aquele ano. */
  escolheAno: (ano: number) => void;
  /** O que vai no pé do cartão: o bloco do que chegou na semana, quando cabe. */
  rodape?: React.ReactNode;
  /** Com um período escolhido, as colunas dos anos de fora ficam apagadas. */
  periodo?: Periodo;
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
      <div className="flex items-end gap-[2px] h-[64px] mt-2 border-b border-border" onMouseLeave={() => setSobre(null)}>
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
                (sobre !== null && sobre !== a.ano) ||
                (sobre === null && periodo && (`${a.ano}-12-31` < periodo.de || `${a.ano}-01-01` > periodo.ate))
                  ? "opacity-40"
                  : ""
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
      {rodape}
    </section>
  );
}

// ------------------------------------------------------------------ o que chegou

/** Capas por fileira: 7 de 34 px cabem nos 300 px do painel. */
const POR_FILEIRA = 7;

function dataDeDiasAtras(dias: number) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Os livros citados nos episódios dos últimos 7 dias, pela capa: é o que
 * mostra que a teia é viva (as rotinas extraem episódio novo todo dia). Semana
 * sem episódio, o que acontece com um podcast só aceso, vira o mês; mês vazio,
 * o bloco some. A contagem ao lado do título abre o período, que tem a lista
 * inteira. Mora no pé do cartão dos anos (`rodape`): com caixa própria não
 * cabia entre o gráfico e a legenda numa tela de 800 px de altura.
 *
 * O episódio e quem citou aparecem num balão ao lado, com o mouse (ou o foco)
 * na capa: em linhas dentro do bloco não cabiam, e o balão sai pra cima da
 * teia, onde há espaço.
 */
export function PainelRecentes({
  grafo,
  viz,
  filtro,
  t,
  fileiras,
  abre,
  realca,
  verTodos,
  className = "",
}: {
  grafo: GrafoTeia;
  viz: Vizinhanca;
  filtro: Filtro;
  t: TextosTeia;
  /** Quantas fileiras de capas cabem (1 ou 2). */
  fileiras: number;
  abre: (e: EscolhaTeia) => void;
  realca: (p: PontoTeia | null) => void;
  /** Abre o período dos últimos `dias` dias. */
  verTodos: (dias: number) => void;
  className?: string;
}) {
  const [sobre, setSobre] = useState<number | null>(null);
  const recentes = useMemo(() => {
    const doFiltro = (j: number) => filtro === null || filtro < 0 || grafo.eps[j][5] === filtro;
    for (const dias of [7, 30]) {
      const desde = dataDeDiasAtras(dias);
      // do episódio mais novo pro mais velho
      const eps = grafo.eps
        .map((e, j) => ({ j, data: String(e[6] || "") }))
        .filter((x) => x.data >= desde && doFiltro(x.j))
        .sort((a, b) => b.data.localeCompare(a.data));
      const livros: number[] = [];
      // livro → [episódio, quem citou] de cada citação no período, a mais nova primeiro
      const onde = new Map<number, [number, number][]>();
      for (const { j } of eps)
        for (const [i, , quem] of viz.livrosDoEp[j]) {
          if (filtro === -1 && bits(grafo.livros[i][8]) < 2) continue;
          if (!onde.has(i)) {
            onde.set(i, []);
            livros.push(i);
          }
          onde.get(i)!.push([j, quem]);
        }
      if (livros.length > 0) return { dias, livros, onde, eps: eps.length, ultimo: eps[0].data };
    }
    return null;
  }, [grafo, viz, filtro]);

  if (!recentes) return null;
  // primeiro os que têm capa: o bloco é pra ser visto
  const comCapa = recentes.livros.filter((i) => grafo.livros[i][5]);
  const semCapa = recentes.livros.filter((i) => !grafo.livros[i][5]);
  const mostrados = [...comCapa, ...semCapa].slice(0, POR_FILEIRA * fileiras);

  const resumo = `${t.paineis.chegouResumo(recentes.livros.length, recentes.eps)} · ${t.paineis.ultimoEpisodio(t.dataCurta(recentes.ultimo))}`;
  /** A citação mais nova do livro no período: episódio, quem citou e quantas outras houve. */
  const citacao = (i: number) => {
    const lista = recentes.onde.get(i) ?? [];
    const [j, quem] = lista[0] ?? [-1, -1];
    return { j, quem: quem >= 0 ? grafo.pessoas[quem] : null, outras: new Set(lista.map((c) => c[0])).size - 1 };
  };
  const foco = sobre !== null && mostrados.includes(sobre) ? { i: sobre, ...citacao(sobre) } : null;
  return (
    <div data-recentes="" className={`relative border-t border-border mt-4 pt-3.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={`${ROTULO} flex items-center gap-2`}>
          {/* o ponto pulsando: tem coisa nova */}
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full rounded-full bg-chart opacity-60 animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-chart" />
          </span>
          {t.paineis.chegou(recentes.dias)}
        </h2>
        <button
          type="button"
          onClick={() => verTodos(recentes.dias)}
          title={resumo}
          aria-label={`${resumo}. ${t.paineis.verTodos}`}
          className="shrink-0 text-[11px] text-accent-light hover:underline"
        >
          {t.livros(recentes.livros.length)} ›
        </button>
      </div>
      <div
        className="grid grid-cols-7 gap-[5px] mt-3"
        onMouseLeave={() => {
          setSobre(null);
          realca(null);
        }}
      >
        {mostrados.map((i) => {
          const capa = urlDaCapa(grafo.livros[i][5]);
          const mascara = grafo.livros[i][8];
          const c = citacao(i);
          return (
            <button
              key={i}
              type="button"
              onClick={() => abre({ tipo: "l", i })}
              onMouseEnter={() => {
                setSobre(i);
                realca({ tipo: "l", i });
              }}
              onFocus={() => setSobre(i)}
              onBlur={() => setSobre(null)}
              // o balão ao lado diz o mesmo pra quem vê; isto é pro leitor de tela
              aria-label={[
                grafo.livros[i][2],
                c.quem && t.paineis.citadoPor(c.quem),
                c.j >= 0 && grafo.eps[c.j][2],
              ]
                .filter(Boolean)
                .join(". ")}
              className="relative block aspect-[2/3] rounded-[3px] overflow-hidden hover:-translate-y-0.5 transition-transform"
              style={{
                // sem capa, a cor que o livro tem na teia
                background: bits(mascara) > 1 ? COR_PONTE : grafo.podcasts[Math.log2(mascara)].cor,
                opacity: capa ? 1 : 0.5,
              }}
            >
              {capa && <img src={capa} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
            </button>
          );
        })}
      </div>

      {/* o balão: o livro, quem citou e em que episódio. Sai pro lado, por cima da teia */}
      {foco && foco.j >= 0 && (
        <div
          aria-hidden="true"
          className={`${CAIXA} pointer-events-none absolute z-30 left-[calc(100%+28px)] bottom-0 w-[290px] p-3.5`}
          // opaco, pra ler por cima da teia. --tema-card e não --color-card: esta
          // é resolvida na raiz do site, com o tema claro
          style={{ background: "var(--tema-card)" }}
        >
          <div className="flex gap-3">
            {urlDaCapa(grafo.livros[foco.i][5]) && (
              <img src={urlDaCapa(grafo.livros[foco.i][5])!} alt="" className="w-11 shrink-0 self-start rounded-[3px]" />
            )}
            <div className="min-w-0">
              <p className="font-serif text-[15px] font-semibold leading-tight line-clamp-2">{grafo.livros[foco.i][2]}</p>
              {grafo.livros[foco.i][3] !== 0 && (
                <p className="text-xs text-muted truncate mt-0.5">{grafo.livros[foco.i][3]}</p>
              )}
            </div>
          </div>
          {foco.quem && <p className="text-xs font-semibold leading-snug mt-3">{t.paineis.citadoPor(foco.quem)}</p>}
          <p className={`flex items-start gap-2 text-xs text-foreground/85 leading-snug ${foco.quem ? "mt-1" : "mt-3"}`}>
            <span
              className="inline-block w-2.5 h-2.5 mt-[3px] rounded-full shrink-0"
              style={{ background: grafo.podcasts[grafo.eps[foco.j][5]].cor }}
            />
            <span className="line-clamp-2">{grafo.eps[foco.j][2]}</span>
          </p>
          <p className="text-[11px] text-muted leading-snug mt-1.5 pl-[18px]">
            {nomeCurto(grafo.podcasts[grafo.eps[foco.j][5]].nome)}
            {t.dataCurta(grafo.eps[foco.j][6]) && ` · ${t.dataCurta(grafo.eps[foco.j][6])}`}
            {foco.outras > 0 && ` · ${t.paineis.eMaisEpisodios(foco.outras)}`}
          </p>
        </div>
      )}
    </div>
  );
}
