import Link from "next/link";
import { hrefEpisodio, hrefLivro } from "@/lib/links";
import { metaTeia } from "@/lib/teia";
import { COR_PONTE, FUNDO_TEIA, mistura } from "@/lib/teiaComum";

/**
 * A vizinhança de um livro na teia, na página dele: os episódios que o
 * citaram e os outros livros que saíram nessas conversas. Desenhada no
 * servidor, em SVG puro: cada ponto é um link comum, sem JavaScript, e a
 * página não baixa o grafo inteiro (~500 KB) por causa de um quadro.
 *
 * As posições saem de uma simulação de molas pequena e sem sorteio (o mesmo
 * livro dá sempre o mesmo desenho). Com muita citação entram só os episódios
 * mais recentes e os livros mais repetidos entre eles: o resto está na teia
 * completa, pra onde o botão leva.
 */

const MAX_EPISODIOS = 14;
const MAX_LIVROS = 26;
const MAX_CAPAS = 12;
const MAX_ROTULOS = 5;

interface LivroRef {
  id: string;
  slug: string | null;
  titulo: string;
  capa_url: string | null;
}

interface No {
  chave: string;
  x: number;
  y: number;
  fixo?: boolean;
}

const corta = (texto: string, max: number) =>
  texto.length > max ? texto.slice(0, max - 1).trimEnd() + "…" : texto;

/** A capa pequena do Open Library (~3 KB): aqui ela aparece com 18 px. */
const capaPequena = (url: string) => url.replace(/-[ML]\.jpg$/, "-S.jpg");

function arruma(nos: No[], fios: [number, number, number][]) {
  for (let passo = 0; passo < 220; passo++) {
    const fx = nos.map(() => 0);
    const fy = nos.map(() => 0);
    for (let a = 0; a < nos.length; a++)
      for (let b = a + 1; b < nos.length; b++) {
        let dx = nos[a].x - nos[b].x;
        let dy = nos[a].y - nos[b].y;
        // dois pontos no mesmo lugar: empurra numa direção que depende só dos índices
        if (dx === 0 && dy === 0) {
          dx = Math.cos(a + b);
          dy = Math.sin(a + b);
        }
        const d2 = Math.max(dx * dx + dy * dy, 25);
        const f = 3200 / d2;
        const d = Math.sqrt(d2);
        fx[a] += (dx / d) * f;
        fy[a] += (dy / d) * f;
        fx[b] -= (dx / d) * f;
        fy[b] -= (dy / d) * f;
      }
    for (const [a, b, comprimento] of fios) {
      const dx = nos[b].x - nos[a].x;
      const dy = nos[b].y - nos[a].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - comprimento) * 0.07;
      fx[a] += (dx / d) * f;
      fy[a] += (dy / d) * f;
      fx[b] -= (dx / d) * f;
      fy[b] -= (dy / d) * f;
    }
    const calma = 1 - passo / 260;
    nos.forEach((no, k) => {
      if (no.fixo) return;
      no.x += Math.max(-12, Math.min(12, fx[k])) * calma;
      no.y += Math.max(-12, Math.min(12, fy[k])) * calma;
    });
  }
}

export default function MiniTeia({
  livro,
  episodios,
  juntos,
}: {
  livro: LivroRef;
  /** Os episódios que citaram o livro, do mais recente pro mais antigo. */
  episodios: { id: string; slug: string | null; titulo: string; podcast: string | null }[];
  /** Os outros livros citados nesses episódios (um por citação). */
  juntos: { episode_id: string; livro: LivroRef }[];
}) {
  let cores: Map<string, string>;
  try {
    cores = new Map(metaTeia().podcasts.map((p) => [p.nome, p.cor]));
  } catch {
    // sem a teia gerada (scripts/teia.mjs), a página do livro segue sem o quadro
    return null;
  }
  const naTeia = `/teia/livro/${encodeURIComponent(livro.slug || livro.id)}`;

  const eps = episodios.slice(0, MAX_EPISODIOS);
  const idxEp = new Map(eps.map((e, k) => [e.id, k]));
  const outros = new Map<string, { livro: LivroRef; eps: Set<number> }>();
  for (const j of juntos) {
    const k = idxEp.get(j.episode_id);
    if (k === undefined || j.livro.id === livro.id) continue;
    const atual = outros.get(j.livro.id);
    if (atual) atual.eps.add(k);
    else outros.set(j.livro.id, { livro: j.livro, eps: new Set([k]) });
  }
  const livros = [...outros.values()]
    .sort((a, b) => b.eps.size - a.eps.size || a.livro.titulo.localeCompare(b.livro.titulo))
    .slice(0, MAX_LIVROS);

  // pouco pra desenhar (livro citado uma vez, sozinho): só o caminho pra teia
  if (eps.length + livros.length < 4) {
    return (
      <p className="mt-10 text-sm">
        <Link href={naTeia} className="text-accent-light hover:underline">
          Ver este livro na teia de livros e episódios →
        </Link>
      </p>
    );
  }

  // 0 é o livro; depois os episódios, em roda; depois os outros livros, cada
  // um nascendo atrás do primeiro episódio que o citou
  const nos: No[] = [{ chave: "centro", x: 0, y: 0, fixo: true }];
  const fios: [number, number, number][] = [];
  const angulo = (k: number) => (2 * Math.PI * k) / eps.length - Math.PI / 2;
  eps.forEach((e, k) => {
    nos.push({ chave: `e${e.id}`, x: 95 * Math.cos(angulo(k)), y: 95 * Math.sin(angulo(k)) });
    fios.push([0, 1 + k, 95]);
  });
  livros.forEach((l, m) => {
    const primeiro = Math.min(...l.eps);
    const a = angulo(primeiro) + ((m % 5) - 2) * 0.14;
    nos.push({ chave: `l${l.livro.id}`, x: 170 * Math.cos(a), y: 170 * Math.sin(a) });
    for (const k of l.eps) fios.push([1 + k, 1 + eps.length + m, 62]);
  });
  arruma(nos, fios);

  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (const no of nos) {
    minX = Math.min(minX, no.x);
    maxX = Math.max(maxX, no.x);
    minY = Math.min(minY, no.y);
    maxY = Math.max(maxY, no.y);
  }
  const borda = 46;
  const caixa = [minX - borda, minY - borda, maxX - minX + borda * 2, maxY - minY + borda * 2];

  const corEp = (k: number) => cores.get(eps[k].podcast ?? "") ?? "#8fa39a";
  const corDoLivro = (l: { eps: Set<number> }) => {
    const podcasts = new Set([...l.eps].map((k) => eps[k].podcast));
    // citado aqui por mais de um podcast: é uma das pontes da teia
    return podcasts.size > 1 ? COR_PONTE : mistura(corEp([...l.eps][0]), FUNDO_TEIA, 0.25);
  };
  const podcastsDaqui = [...new Set(eps.map((e) => e.podcast).filter(Boolean))] as string[];
  const escondidos = episodios.length - eps.length;

  return (
    <section className="mt-14">
      <div
        data-theme="dark"
        className="overflow-hidden rounded-3xl border border-border text-foreground"
        style={{ background: `radial-gradient(ellipse at 50% 55%, #0d2019 0%, ${FUNDO_TEIA} 70%)` }}
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-7 sm:pt-6">
          <div>
            <h2 className="text-[11px] font-semibold text-muted uppercase tracking-widest">Este livro na teia</h2>
            <p className="text-xs text-muted mt-1 max-w-xs leading-relaxed">
              Os episódios que o citaram e o que mais saiu nessas conversas.
              {escondidos > 0 && ` Aqui, os ${eps.length} mais recentes de ${episodios.length}.`}
            </p>
          </div>
          <Link
            href={naTeia}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 bg-accent hover:bg-accent-hover text-on-accent text-xs font-semibold rounded-full transition-colors"
          >
            Abrir na teia
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        <svg
          viewBox={caixa.map((v) => v.toFixed(0)).join(" ")}
          role="img"
          aria-label={`${livro.titulo} ligado a ${eps.length} episódios e ${livros.length} outros livros`}
          className="mini-teia block w-full max-h-[440px]"
        >
          {fios.map(([a, b], k) => (
            <line
              key={k}
              x1={nos[a].x.toFixed(1)}
              y1={nos[a].y.toFixed(1)}
              x2={nos[b].x.toFixed(1)}
              y2={nos[b].y.toFixed(1)}
              // o fio leva a cor do episódio, que é sempre uma das pontas
              stroke={corEp((a === 0 ? b : a) - 1)}
              strokeOpacity={a === 0 ? 0.55 : 0.3}
              strokeWidth={a === 0 ? 1 : 0.7}
            />
          ))}

          {livros.map((l, m) => {
            const no = nos[1 + eps.length + m];
            const cor = corDoLivro(l);
            const comCapa = m < MAX_CAPAS && l.livro.capa_url;
            return (
              <a key={l.livro.id} href={hrefLivro(l.livro)}>
                <title>{l.livro.titulo}</title>
                {comCapa ? (
                  <>
                    <rect x={no.x - 10} y={no.y - 14.5} width={20} height={29} rx={2} fill={cor} />
                    <image
                      href={capaPequena(l.livro.capa_url!)}
                      x={no.x - 9}
                      y={no.y - 13.5}
                      width={18}
                      height={27}
                      preserveAspectRatio="xMidYMid slice"
                    />
                  </>
                ) : (
                  // sem capa, um retângulo de livro: bolinha é episódio
                  <rect x={no.x - 4.5} y={no.y - 6.5} width={9} height={13} rx={1.5} fill={cor} />
                )}
                {m < MAX_ROTULOS && (
                  <text
                    x={no.x}
                    y={no.y + (comCapa ? 27 : 17)}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill="#ece6d6"
                    stroke={FUNDO_TEIA}
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {corta(l.livro.titulo, 26)}
                  </text>
                )}
              </a>
            );
          })}

          {eps.map((e, k) => (
            <a key={e.id} href={hrefEpisodio(e)}>
              <title>{e.titulo}</title>
              <circle cx={nos[1 + k].x} cy={nos[1 + k].y} r={5.5} fill={corEp(k)} />
            </a>
          ))}

          {/* o livro da página, no meio */}
          {livro.capa_url ? (
            <>
              <rect x={-19} y={-28} width={38} height={56} rx={3} fill={COR_PONTE} />
              <image
                href={livro.capa_url}
                x={-17.5}
                y={-26.5}
                width={35}
                height={53}
                preserveAspectRatio="xMidYMid slice"
              />
            </>
          ) : (
            <circle cx={0} cy={0} r={13} fill={COR_PONTE} />
          )}
        </svg>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-5 sm:px-7 sm:pb-6 text-xs text-muted">
          {podcastsDaqui.map((nome) => (
            <span key={nome} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ background: cores.get(nome) ?? "#8fa39a" }}
                aria-hidden="true"
              />
              {nome}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-3 rounded-[2px] bg-foreground/60" aria-hidden="true" />
            livro citado junto
          </span>
        </div>
      </div>
    </section>
  );
}
