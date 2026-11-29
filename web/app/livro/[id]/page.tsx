import type { Metadata } from "next";
import { listaE } from "@/lib/site";
import { supabase } from "@/lib/dados";
import ComprarAmazon from "@/components/ComprarAmazon";
import { ESTANTES, PODCASTS_EM_INGLES, podcastVisivel } from "@/lib/podcasts";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { hrefEpisodio, hrefFala, hrefLivro, hrefPessoa, linkAmazon, linkAmazonEua } from "@/lib/links";
import { resolverLivro } from "@/lib/resolver";
import BookCover from "@/components/BookCover";
import Compartilhar from "@/components/Compartilhar";
import ListaCitacoes from "@/components/ListaCitacoes";
import MiniTeia from "@/components/MiniTeia";
import Newsletter from "@/components/Newsletter";
import { formatTimestamp } from "@/lib/tempo";

// Sem prazo: o site lê o retrato do banco tirado no build (lib/dados.ts), então
// os dados só mudam com deploy novo, que já zera o cache. Remontar a cada dia
// só gastava CPU e ISR writes com robôs (cota da Vercel estourada em nov/2026).
export const revalidate = false;
// Liga o cache por livro sem montar nenhum no build: cada um entra no cache
// na primeira visita. Montar os mais citados no build não adiantou (07/11/2026):
// na Vercel a página montada no build é remontada na primeira visita mesmo
// assim. Quem esquenta o cache depois do deploy é o workflow aquecer-cache.
export async function generateStaticParams() {
  return [];
}

/**
 * Metadata por livro. É esta página que viaja no WhatsApp, então o título e a
 * descrição precisam dizer o que o link é sem a pessoa abrir: qual livro, quem
 * recomendou e quantas vezes.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: param } = await params;
  const ref = await resolverLivro(param);
  if (!ref) return { title: "Livro não encontrado" };
  const id = ref.id;
  const endereco = hrefLivro(ref);

  const { data: livro } = await supabase
    .from("livros")
    .select("titulo, autor, capa_url, episode_livros(episodes(podcasts(nome)))")
    .eq("id", id)
    .single();

  if (!livro) return { title: "Livro não encontrado" };

  const rels = ((livro.episode_livros ?? []) as any[]).filter((r) =>
    podcastVisivel(r.episodes?.podcasts?.nome)
  );
  if (rels.length === 0) return { title: "Livro não encontrado" };

  const citacoes = rels.length;
  const podcasts = [
    ...new Set(rels.map((r) => r.episodes?.podcasts?.nome) as string[]),
  ];

  const porQuem = podcasts.length ? ` em ${listaE(podcasts)}` : "";
  const vezes = citacoes === 1 ? "1 vez" : `${citacoes} vezes`;
  const titulo = livro.autor ? `${livro.titulo} — ${livro.autor}` : livro.titulo;
  const descricao = `Citado ${vezes}${porQuem}. Veja o trecho do episódio e o minuto exato de cada menção.`;

  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: endereco },
    openGraph: {
      type: "article",
      title: titulo,
      description: descricao,
      url: endereco,
      // A imagem vem de opengraph-image.tsx (título, autor e a fala de quem
      // indicou). A capa sozinha era pequena demais pro card do WhatsApp.
    },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}


function formatDate(dateStr: string) {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

interface Citacao {
  contexto: string | null;
  timestamp_seg: number | null;
  // Só existem nos episódios já reprocessados com o extrator novo; os demais
  // caem no layout antigo (paráfrase + minuto).
  citacao_literal: string | null;
  quem_citou: string | null;
  podcast: string | null;
  natureza: "recomenda" | "menciona" | "critica" | null;
  episode_id: string;
  episode_slug: string | null;
  titulo: string;
  ep_number: string | null;
  data: string;
  link_youtube: string;
}

/** "TÍTULO | Os Sócios 296" -> "TÍTULO": o número já aparece no selo. */
function tituloLimpo(titulo: string, epNumber: string | null) {
  return epNumber ? titulo.replace(/\s*\|[^|]*$/, "") : titulo;
}

const LIMITE_CARDS = 3;
function linkMinuto(c: Citacao) {
  return c.timestamp_seg != null ? `${c.link_youtube}&t=${c.timestamp_seg}s` : null;
}

/** Citação completa: fala em destaque, quem disse, contexto e o botão pro minuto. */
function CardCitacao({ c, livro }: { c: Citacao; livro: { id: string; slug: string | null; titulo: string } }) {
  const minuto = linkMinuto(c);
  return (
    <article className="p-6 sm:p-7 bg-card border border-border rounded-2xl">
      {c.citacao_literal ? (
        <>
          <blockquote className="font-serif text-xl sm:text-2xl leading-snug text-foreground">
            “{c.citacao_literal}”
          </blockquote>
          <div className="flex items-center gap-3 flex-wrap mt-4">
            {c.quem_citou && (
              <Link
                href={hrefPessoa(c.quem_citou)}
                className="text-sm font-semibold text-foreground hover:underline"
              >
                — {c.quem_citou}
              </Link>
            )}
          </div>
          {c.contexto && (
            <p className="text-sm text-muted leading-relaxed mt-4">{c.contexto}</p>
          )}
        </>
      ) : (
        c.contexto && (
          <p className="text-base text-foreground/80 leading-relaxed">{c.contexto}</p>
        )
      )}

      <div className="flex items-center justify-between gap-4 flex-wrap mt-6 pt-5 border-t border-border">
        <Link
          href={hrefEpisodio({ id: c.episode_id, slug: c.episode_slug })}
          className="min-w-0 text-sm text-muted hover:text-foreground transition-colors leading-snug"
        >
          {c.ep_number && <span className="font-mono text-xs mr-2">#{c.ep_number}</span>}
          {tituloLimpo(c.titulo, c.ep_number)}
          <span className="text-xs text-muted/70 whitespace-nowrap">
            {" · "}
            {formatDate(c.data)}
          </span>
        </Link>

        {/* O único botão cheio da página: o minuto exato é o que este site
            tem e os outros não. */}
        <div className="flex items-center gap-2 shrink-0">
          {minuto && (
            <a
              href={minuto}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-accent hover:bg-accent-hover text-on-accent text-sm font-semibold rounded-full transition-colors"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
              Ouvir o trecho
              <span className="font-mono font-normal opacity-90">
                {formatTimestamp(c.timestamp_seg!)}
              </span>
            </a>
          )}
          {c.citacao_literal && (
            <Compartilhar
              caminho={hrefFala({ id: c.episode_id, slug: c.episode_slug }, livro)}
              titulo={`${c.quem_citou ? `${c.quem_citou} sobre` : "Sobre"} ${livro.titulo}`}
              rotulo="Compartilhar esta fala"
            />
          )}
        </div>
      </div>
    </article>
  );
}

export default async function LivroPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // aceita o slug (/livro/em-nome-do-povo) e o id antigo, que redireciona
  const { id: param } = await params;
  const ref = await resolverLivro(param);
  if (!ref) return notFound();
  if (ref.slug && param !== ref.slug) permanentRedirect(hrefLivro(ref));
  const id = ref.id;

  const { data: livro, error } = await supabase
    .from("livros")
    .select(
      "*, episode_livros(contexto, timestamp_seg, citacao_literal, quem_citou, natureza, episode_id, episodes(titulo, slug, ep_number, data, link_youtube, podcasts(nome)))"
    )
    .eq("id", id)
    .maybeSingle();

  // erro do banco lança em vez de virar 404 no cache (ver lib/resolver)
  if (error) throw new Error(`Erro ao carregar o livro: ${error.message}`);
  if (!livro) return notFound();

  const citacoes: Citacao[] = (livro.episode_livros ?? [])
    // citação de podcast oculto não aparece (lib/podcasts)
    .filter((rel: any) => podcastVisivel(rel.episodes?.podcasts?.nome))
    .map((rel: any) => ({
      contexto: rel.contexto,
      timestamp_seg: rel.timestamp_seg,
      citacao_literal: rel.citacao_literal,
      quem_citou: rel.quem_citou,
      podcast: rel.episodes.podcasts?.nome ?? null,
      natureza: rel.natureza,
      episode_id: rel.episode_id,
      episode_slug: rel.episodes.slug ?? null,
      titulo: rel.episodes.titulo,
      ep_number: rel.episodes.ep_number,
      data: rel.episodes.data,
      link_youtube: rel.episodes.link_youtube,
    }))
    .sort(
      (a: Citacao, b: Citacao) =>
        new Date(b.data).getTime() - new Date(a.data).getTime()
    );

  // Livro que só foi citado em podcast oculto não tem página.
  if (citacoes.length === 0) return notFound();

  const citadoEmIngles = (livro.episode_livros ?? []).some((rel: any) =>
    PODCASTS_EM_INGLES.includes(rel.episodes?.podcasts?.nome)
  );

  // A citação do card de destaque: com fala literal, recomendação antes de
  // menção, e a mais recente entre as empatadas (a lista já vem por data).
  const destaque =
    [...citacoes].sort(
      (a, b) =>
        Number(Boolean(b.citacao_literal)) - Number(Boolean(a.citacao_literal)) ||
        // em português antes de inglês, igual ao cartão de compartilhamento
        Number(PODCASTS_EM_INGLES.includes(a.podcast ?? "")) -
          Number(PODCASTS_EM_INGLES.includes(b.podcast ?? "")) ||
        Number(b.natureza === "recomenda") - Number(a.natureza === "recomenda")
    )[0];

  // Prova social do topo: de quando a quando, e quem citou (mais vezes primeiro).
  // episódio sem data não entra na conta (e não derruba a página)
  const anos = citacoes
    .map((c) => Number(c.data?.slice(0, 4)))
    .filter((a) => Number.isFinite(a) && a > 0);
  const anoInicial = anos.length ? Math.min(...anos) : 0;
  const anoFinal = anos.length ? Math.max(...anos) : 0;
  const contaQuem = new Map<string, number>();
  for (const c of citacoes)
    if (c.quem_citou) contaQuem.set(c.quem_citou, (contaQuem.get(c.quem_citou) ?? 0) + 1);
  const quemCitou = [...contaQuem.entries()].sort((a, b) => b[1] - a[1]).map(([q]) => q);

  // Livros citados nos mesmos episódios. É a única recomendação que este
  // acervo pode fazer com honestidade: não é "quem leu isso leu aquilo", é
  // "saiu na mesma conversa".
  const episodeIds = citacoes.map((c) => c.episode_id);
  const { data: coCitadosRaw } = episodeIds.length
    ? await supabase
        .from("episode_livros")
        .select("episode_id, livro_id, livros(id, slug, titulo, autor, tipo, capa_url)")
        .in("episode_id", episodeIds)
        .neq("livro_id", id)
    : { data: [] };

  const juntos = new Map<
    string,
    {
      id: string;
      titulo: string;
      autor: string | null;
      capa_url: string | null;
      slug: string | null;
      vezes: number;
    }
  >();
  for (const rel of (coCitadosRaw ?? []) as any[]) {
    const l = rel.livros;
    if (!l || l.tipo !== "livro") continue;
    const atual = juntos.get(l.id);
    if (atual) atual.vezes += 1;
    else
      juntos.set(l.id, {
        id: l.id,
        titulo: l.titulo,
        autor: l.autor,
        capa_url: l.capa_url ?? null,
        slug: l.slug ?? null,
        vezes: 1,
      });
  }
  const coCitados = [...juntos.values()]
    .sort((a, b) => b.vezes - a.vezes || a.titulo.localeCompare(b.titulo))
    .slice(0, 6);

  return (
    <div className="max-w-3xl mx-auto">
      <Link
        href={ESTANTES}
        className="inline-flex items-center gap-2 text-sm text-muted hover:text-foreground transition-colors mb-8"
      >
        <svg
          className="w-4 h-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M15 19l-7-7 7-7"
          />
        </svg>
        Estantes
      </Link>

      {/* Topo: a capa desfocada tinge o cartão; a capa nítida em cima, com
          sombra de livro de verdade. Comprar é o botão cheio — é o que paga
          o site — e ouvir a fala vem do lado. */}
      <header className="relative overflow-hidden mb-12 rounded-3xl border border-border bg-card px-6 py-8 sm:p-10">
        {livro.capa_url && (
          <div
            className="pointer-events-none absolute inset-0 scale-125 opacity-30 blur-3xl"
            // entre aspas: URL com parêntese ou espaço quebrava o url()
            style={{ backgroundImage: `url(${JSON.stringify(livro.capa_url)})`, backgroundSize: "cover", backgroundPosition: "center" }}
            aria-hidden="true"
          />
        )}

        <div className="relative flex flex-col sm:flex-row items-center sm:items-end gap-6 sm:gap-10 text-center sm:text-left">
          {/* self-start no computador: sem isso o flex estica a capa até a
              altura da coluna de texto */}
          <BookCover
            titulo={livro.titulo}
            autor={livro.autor}
            capaUrl={livro.capa_url}
            size="lg"
            carregar="eager"
            destino
            className="w-36 sm:w-44 shrink-0 sm:self-start shadow-[0_24px_50px_-18px_rgba(43,37,33,0.7)] -rotate-1"
          />

          <div className="min-w-0">
            <h1 className="font-serif text-3xl sm:text-5xl font-semibold tracking-tight leading-tight">
              {livro.titulo}
            </h1>
            {/* o título de fora, pra quem conhece o livro pelo nome original */}
            {livro.titulo_original && (
              <p className="font-serif italic text-muted text-lg sm:text-xl mt-1">{livro.titulo_original}</p>
            )}
            <p className="text-muted text-lg mt-2">
              {livro.autor ?? (
                <span className="italic text-muted/60">autor não citado no episódio</span>
              )}
            </p>

            {/* Do que o livro trata, no topo e não depois das citações: em
                livro muito citado a lista empurrava o texto pra milhares de
                pixels abaixo. Texto próprio, escrito a partir da sinopse
                (flows.descricoes), não a da editora. */}
            {livro.descricao && (
              <p className="text-[15px] sm:text-base text-foreground/80 leading-relaxed mt-4 max-w-xl">
                {livro.descricao}
              </p>
            )}

            {/* Os temas saíram daqui de propósito: `livros.temas` vem de texto
                livre da extração e não é afirmação confiável sobre o livro.
                A estante usa as categorias de lib/categorias pra filtrar. */}

            <p className="text-sm text-muted mt-5 leading-relaxed">
              Citado em <span className="font-semibold text-foreground">{citacoes.length}</span>{" "}
              {citacoes.length === 1 ? "episódio" : "episódios"}
              {anos.length > 0 && anoInicial !== anoFinal && (
                <>
                  , de {anoInicial} a {anoFinal}
                </>
              )}
              {quemCitou.length > 0 && (
                <>
                  , por{" "}
                  <span className="text-foreground">
                    {/* "A", "A e B", "A, B e mais 9" */}
                    {quemCitou.length > 2 ? quemCitou.slice(0, 2).join(", ") : quemCitou.join(" e ")}
                  </span>
                  {quemCitou.length > 2 && ` e mais ${quemCitou.length - 2}`}
                </>
              )}
              .
            </p>

            <div className="flex items-center justify-center sm:justify-start gap-3 mt-6 flex-wrap">
              <ComprarAmazon
                br={linkAmazon(livro)}
                eua={linkAmazonEua(livro, citadoEmIngles)}
                estilo="botao"
              />
              {linkMinuto(destaque) && (
                <a
                  href={linkMinuto(destaque)!}
                  data-trecho={`${livro.titulo}${destaque.quem_citou ? ` — ${destaque.quem_citou}` : ""}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 border border-border bg-background/60 hover:bg-card-hover text-sm font-medium rounded-full transition-colors"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  Ouvir a citação
                </a>
              )}
              <Compartilhar
                caminho={hrefLivro(ref)}
                titulo={livro.autor ? `${livro.titulo}, de ${livro.autor}` : livro.titulo}
                rotulo="Compartilhar este livro"
                texto="Compartilhar"
              />
            </div>
          </div>
        </div>
      </header>

      {/* Citações. Até três, cada uma ganha o card inteiro. Acima disso
          (há livro com 20), só a melhor fica em destaque e o resto vira uma
          lista enxuta, uma linha por episódio, com a fala recolhida e filtro
          por quem citou. */}
      <h2 className="text-[11px] font-semibold text-muted uppercase tracking-widest mb-4">
        O que disseram sobre este livro
      </h2>

      {citacoes.length <= LIMITE_CARDS ? (
        <div className="flex flex-col gap-5">
          {citacoes.map((c) => (
            <CardCitacao key={c.episode_id} c={c} livro={{ ...ref, titulo: livro.titulo }} />
          ))}
        </div>
      ) : (
        <>
          <CardCitacao c={destaque} livro={{ ...ref, titulo: livro.titulo }} />

          <ListaCitacoes citacoes={citacoes} livro={{ ...ref, titulo: livro.titulo }} />
        </>
      )}

      {/* O livro no meio dos episódios que o citaram e dos livros que saíram
          junto: um pedaço da teia (/teia), com a porta pra ela inteira. */}
      <MiniTeia
        livro={{ id, slug: ref.slug ?? null, titulo: livro.titulo, capa_url: livro.capa_url ?? null }}
        episodios={citacoes.map((c) => ({
          id: c.episode_id,
          slug: c.episode_slug,
          titulo: c.titulo,
          podcast: c.podcast,
        }))}
        juntos={((coCitadosRaw ?? []) as any[])
          .filter((r) => r.livros?.tipo === "livro")
          .map((r) => ({
            episode_id: r.episode_id,
            livro: {
              id: r.livros.id,
              slug: r.livros.slug ?? null,
              titulo: r.livros.titulo,
              capa_url: r.livros.capa_url ?? null,
            },
          }))}
      />

      {coCitados.length > 0 && (
        <section className="mt-14">
          <h2 className="text-[11px] font-semibold text-muted uppercase tracking-widest mb-1">
            Citados nos mesmos episódios
          </h2>
          <p className="text-xs text-muted mb-4">
            Livros que apareceram na mesma conversa.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {coCitados.map((l) => (
              <Link
                key={l.id}
                href={hrefLivro(l)}
                className="group flex gap-3 p-3 bg-card border border-border rounded-xl hover:border-accent/30 hover:bg-card-hover transition-all"
              >
                <BookCover
                  titulo={l.titulo}
                  autor={l.autor}
                  capaUrl={l.capa_url}
                  className="w-12 shrink-0 shadow-sm"
                />
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold leading-snug text-foreground group-hover:text-accent-light transition-colors line-clamp-2">
                    {l.titulo}
                  </h3>
                  <p className="text-[11px] text-muted mt-0.5 line-clamp-1">
                    {l.autor ?? "—"}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* quem chegou por um livro compartilhado é o leitor mais provável de
          querer mais livros */}
      <Newsletter />
    </div>
  );
}
