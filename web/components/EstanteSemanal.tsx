"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import BookCover from "./BookCover";
import {
  anoDe,
  capaDe,
  hojeEmDias,
  periodo,
  rotuloSemana,
  semanaDe,
  semanas as agrupaSemanas,
  type AcervoSemanal,
  type LivroNaEstante,
} from "@/lib/estanteSemanal";

/**
 * A estante unificada: os livros de todos os podcasts, semana a semana (a
 * mais recente primeiro), com uma faixa embaixo de cada capa nas cores dos
 * podcasts que o citaram. Filtra por podcast e por período; "Último mês",
 * "Último ano" e "Sempre" viram uma estante só, do mais citado pro menos, e
 * é aí que mora o ranking que antes tinha bloco próprio na home.
 *
 * A home embute só as semanas recentes; o resto vem de /estante.json, baixado
 * na primeira vez que a pessoa pede algo mais antigo. Os filtros são botões,
 * não links: não criam endereço novo pros robôs (cota da Vercel).
 */

type Modo = "semanas" | "mes" | "ano" | "sempre";

const MODOS: { id: Modo; rotulo: string }[] = [
  { id: "semanas", rotulo: "Semana a semana" },
  { id: "mes", rotulo: "Último mês" },
  { id: "ano", rotulo: "Último ano" },
  { id: "sempre", rotulo: "Sempre" },
];

const SEMANAS_DE_CADA_VEZ = 4;
const LIVROS_POR_PAGINA = 24;

export default function EstanteSemanal({ inicial }: { inicial: AcervoSemanal }) {
  const [acervo, setAcervo] = useState(inicial);
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [modo, setModo] = useState<Modo>("semanas");
  const [ativos, setAtivos] = useState<Set<number>>(() => new Set());
  const [quantasSemanas, setQuantasSemanas] = useState(SEMANAS_DE_CADA_VEZ);
  const [abertas, setAbertas] = useState<Set<number>>(() => new Set());
  const [limite, setLimite] = useState(LIVROS_POR_PAGINA);
  // "Esta semana" e "Semana passada" dependem do dia de quem abre: só depois
  // de montar, pra página gerada no build não ficar dizendo a semana errada.
  const [hoje, setHoje] = useState<number | null>(null);
  useEffect(() => setHoje(hojeEmDias()), []);

  const completo = acervo.desde === 0;
  async function carregaTudo() {
    if (completo || carregando) return;
    setCarregando(true);
    setFalhou(false);
    try {
      const r = await fetch("/estante.json");
      if (!r.ok) throw new Error(String(r.status));
      setAcervo(await r.json());
    } catch {
      setFalhou(true);
    } finally {
      setCarregando(false);
    }
  }

  // Primeiro dia que o modo precisa; antes do que veio embutido, baixa o resto.
  const desdeDoModo =
    modo === "mes" ? (hoje ?? 0) - 30 : modo === "ano" ? (hoje ?? 0) - 365 : modo === "sempre" ? 0 : null;
  useEffect(() => {
    if (desdeDoModo !== null && hoje !== null && desdeDoModo < acervo.desde) carregaTudo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desdeDoModo, hoje, acervo.desde]);

  const listaSemanas = useMemo(() => agrupaSemanas(acervo, ativos), [acervo, ativos]);
  const listaPeriodo = useMemo(
    () => (desdeDoModo === null || hoje === null ? [] : periodo(acervo, ativos, desdeDoModo)),
    [acervo, ativos, desdeDoModo, hoje]
  );

  function trocaPodcast(k: number) {
    setAtivos((atual) => {
      // com todos acesos, tocar num deixa só ele; tocar no último aceso volta a todos
      const novo = new Set(atual);
      if (novo.has(k)) novo.delete(k);
      else novo.add(k);
      return novo.size === acervo.podcasts.length ? new Set() : novo;
    });
    setLimite(LIVROS_POR_PAGINA);
  }

  function maisSemanas() {
    const quer = quantasSemanas + SEMANAS_DE_CADA_VEZ;
    setQuantasSemanas(quer);
    if (quer >= listaSemanas.length) carregaTudo();
  }

  const anoAtual = anoDe(listaSemanas[0]?.inicio ?? hoje ?? 0);
  const semanaAtual = hoje !== null ? semanaDe(hoje) : null;
  const temMaisSemanas = listaSemanas.length > quantasSemanas || !completo;

  return (
    <div>
      {/* Filtros: grudam embaixo do menu enquanto a estante rola */}
      <div className="sticky top-14 z-30 -mx-8 lg:-mx-12 px-8 lg:px-12 py-2.5 bg-background/90 backdrop-blur-xl border-b border-border">
        <div className="flex gap-1.5 overflow-x-auto tags-scroll -mx-1 px-1" role="tablist" aria-label="Período">
          {MODOS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={modo === m.id}
              onClick={() => {
                setModo(m.id);
                setLimite(LIVROS_POR_PAGINA);
              }}
              className={`shrink-0 h-8 px-3.5 rounded-full text-sm font-medium transition-colors ${
                modo === m.id
                  ? "bg-foreground text-background"
                  : "text-muted hover:text-foreground hover:bg-card-hover"
              }`}
            >
              {m.rotulo}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto tags-scroll -mx-1 px-1" aria-label="Podcasts">
          <button
            type="button"
            aria-pressed={ativos.size === 0}
            onClick={() => setAtivos(new Set())}
            className={`shrink-0 h-8 px-3 rounded-full border text-xs font-medium transition-colors ${
              ativos.size === 0
                ? "border-foreground/60 text-foreground"
                : "border-border text-muted hover:text-foreground"
            }`}
          >
            Todos
          </button>
          {acervo.podcasts.map((p, k) => {
            const aceso = ativos.size === 0 || ativos.has(k);
            return (
              <button
                key={p.slug}
                type="button"
                aria-pressed={ativos.has(k)}
                onClick={() => trocaPodcast(k)}
                title={p.nome}
                className={`shrink-0 h-8 pl-2.5 pr-3 inline-flex items-center gap-1.5 rounded-full border text-xs font-medium transition-[color,border-color,opacity] ${
                  ativos.has(k)
                    ? "border-foreground/60 text-foreground bg-card"
                    : aceso
                      ? "border-border text-foreground hover:border-foreground/40"
                      : "border-border text-muted opacity-60 hover:opacity-100"
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.cor }} />
                {p.curto}
              </button>
            );
          })}
        </div>
      </div>

      {modo === "semanas" ? (
        <div className="mt-6 flex flex-col gap-10 sm:gap-12">
          {listaSemanas.slice(0, quantasSemanas).map((s) => {
            const aberta = abertas.has(s.inicio);
            const relativo =
              semanaAtual === null
                ? null
                : s.inicio === semanaAtual
                  ? "Esta semana"
                  : s.inicio === semanaAtual - 7
                    ? "Semana passada"
                    : null;
            const pods = [...new Set(s.livros.flatMap((l) => l.pods))].sort((a, b) => a - b);
            return (
              <section key={s.inicio} aria-label={`Semana de ${rotuloSemana(s.inicio, anoAtual)}`}>
                <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
                  <h3 className="font-serif text-xl sm:text-2xl font-semibold tracking-tight">
                    {relativo ? (
                      <>
                        {relativo}{" "}
                        <span className="text-muted font-normal text-base sm:text-lg">
                          · {rotuloSemana(s.inicio, anoAtual)}
                        </span>
                      </>
                    ) : (
                      <>Semana de {rotuloSemana(s.inicio, anoAtual)}</>
                    )}
                  </h3>
                  <span className="flex items-center gap-2 text-sm text-muted">
                    <span className="flex -space-x-0.5" aria-hidden="true">
                      {pods.map((k) => (
                        <span
                          key={k}
                          className="w-2.5 h-2.5 rounded-full ring-2 ring-background"
                          style={{ backgroundColor: acervo.podcasts[k]?.cor }}
                        />
                      ))}
                    </span>
                    {s.livros.length} {s.livros.length === 1 ? "livro" : "livros"}
                  </span>
                </header>
                <Grade
                  acervo={acervo}
                  livros={aberta ? s.livros : s.livros.slice(0, 16)}
                  recolhida={!aberta}
                />
                {!aberta && s.livros.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setAbertas((a) => new Set(a).add(s.inicio))}
                    className={`mt-4 text-sm font-medium text-muted hover:text-foreground hover:underline ${
                      s.livros.length > 16
                        ? ""
                        : s.livros.length > 12
                          ? "lg:hidden"
                          : s.livros.length > 8
                            ? "md:hidden"
                            : "sm:hidden"
                    }`}
                  >
                    Ver os {s.livros.length} livros da semana →
                  </button>
                )}
              </section>
            );
          })}
          {listaSemanas.length === 0 && !carregando && (
            <p className="text-muted text-sm">Nenhum livro nas semanas recentes desse filtro.</p>
          )}
          {temMaisSemanas && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={maisSemanas}
                disabled={carregando}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent hover:bg-accent-hover text-on-accent text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
              >
                {carregando ? "Carregando o acervo…" : "Ver semanas anteriores"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6">
          <p className="text-sm text-muted mb-4">
            {hoje === null || (carregando && listaPeriodo.length === 0)
              ? "Carregando o acervo…"
              : `${listaPeriodo.length.toLocaleString("pt-BR")} ${listaPeriodo.length === 1 ? "livro citado" : "livros citados"} ${
                  modo === "mes" ? "nos últimos 30 dias" : modo === "ano" ? "nos últimos 12 meses" : "desde o primeiro episódio"
                }, do mais citado pro menos.`}
          </p>
          <Grade acervo={acervo} livros={listaPeriodo.slice(0, limite)} contagem />
          {listaPeriodo.length > limite && (
            <div className="flex justify-center mt-6">
              <button
                type="button"
                onClick={() => setLimite((l) => l + LIVROS_POR_PAGINA * 2)}
                className="px-5 py-2.5 border border-border hover:bg-card-hover text-sm font-semibold rounded-full transition-colors"
              >
                Ver mais livros
              </button>
            </div>
          )}
          {modo === "sempre" && (
            <p className="mt-6 text-center text-sm">
              <Link href="/livros-em-comum" className="text-muted hover:text-foreground hover:underline">
                Os livros que todos os podcasts citam, com a fala de cada um →
              </Link>
            </p>
          )}
        </div>
      )}
      {falhou && (
        <p className="mt-4 text-sm text-muted text-center">
          Não deu pra carregar o acervo agora.{" "}
          <button type="button" onClick={carregaTudo} className="underline hover:text-foreground">
            Tentar de novo
          </button>
        </p>
      )}
    </div>
  );
}

/** As capas em grade. Recolhida, mostra duas fileiras em cada largura de tela. */
function Grade({
  acervo,
  livros,
  recolhida = false,
  contagem = false,
}: {
  acervo: AcervoSemanal;
  livros: LivroNaEstante[];
  recolhida?: boolean;
  contagem?: boolean;
}) {
  return (
    <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-5 sm:gap-x-4">
      {livros.map((l, posicao) => {
        const [ref, titulo, autor, capa] = acervo.livros[l.i];
        const nomes = l.pods.map((k) => acervo.podcasts[k]?.curto).join(", ");
        const esconde = !recolhida
          ? ""
          : posicao >= 12
            ? "hidden lg:block"
            : posicao >= 8
              ? "hidden md:block"
              : posicao >= 6
                ? "hidden sm:block"
                : "";
        return (
          <li key={ref} className={`min-w-0 ${esconde}`}>
            <Link
              href={`/livro/${ref}`}
              title={`${titulo}${autor ? ` — ${autor}` : ""} · citado por ${nomes}`}
              className="group block"
            >
              <BookCover
                titulo={titulo}
                autor={autor}
                capaUrl={capaDe(capa)}
                className="w-full shadow-md rounded-b-none transition-transform duration-300 group-hover:-translate-y-1"
              />
              {/* A faixa: uma cor por podcast que citou */}
              <div className="flex h-1.5 rounded-b-sm overflow-hidden" aria-hidden="true">
                {l.pods.map((k) => (
                  <span key={k} className="flex-1" style={{ backgroundColor: acervo.podcasts[k]?.cor }} />
                ))}
              </div>
              <span className="mt-2 block text-xs font-medium leading-snug line-clamp-2 group-hover:underline">
                {titulo}
              </span>
              <span className="sr-only">Citado por {nomes}.</span>
              {contagem ? (
                <span className="block text-[11px] text-muted mt-0.5">
                  {l.n} {l.n === 1 ? "citação" : "citações"}
                </span>
              ) : (
                autor && <span className="hidden sm:block text-[11px] text-muted truncate mt-0.5">{autor}</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
