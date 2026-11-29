import { supabase, todas } from "@/lib/dados";
import {
  APRESENTADORES,
  ESTANTES_EM_BREVE,
  PODCASTS_EM_INGLES,
  estantesDoMenu,
  livroDaCasa,
  podcastVisivel,
} from "@/lib/podcasts";
import { Posicao } from "@/components/Rankings";
import Link from "next/link";
import BookCover from "@/components/BookCover";
import CapaPodcast from "@/components/CapaPodcast";
import SeloEstante from "@/components/SeloEstante";
import HomeSearch from "@/components/HomeSearch";
import { slugify } from "@/lib/slug";
import { hrefLivro } from "@/lib/links";
import Newsletter from "@/components/Newsletter";
import MuralCapas, { type CapaMural } from "@/components/MuralCapas";
import BaralhoCitacoes, { type Destaque } from "@/components/BaralhoCitacoes";
import { carregarEmComum } from "@/lib/emComum";
import { NumberTicker } from "@/components/ui/number-ticker";
import { LinhaRanking } from "@/components/RankingEmComum";
import ChamadaTeia from "@/components/ChamadaTeia";

// Sem prazo: o site lê o retrato do banco tirado no build (lib/dados.ts), então
// os dados só mudam com deploy novo, que já zera o cache. Remontar a cada dia
// só gastava CPU e ISR writes com robôs (cota da Vercel estourada em nov/2026).
export const revalidate = false;

/**
 * Fala que anuncia o assunto do episódio ("Hoje vamos falar de mais um livro,
 * o Almanaque…") é recomendação no papel, mas na carta do dia não diz nada
 * sobre o livro. Fica fora do baralho; a página do livro continua mostrando.
 */
const ABERTURA_DE_EPISODIO =
  /^\W*(hoje|nesse|neste|no) (a gente |n[óo]s )?(vamos|vai|epis[óo]dio|v[íi]deo)|^\W*(fala,? )?(pessoal|galera)\b|^\W*(bem[- ]vindos?|sejam? bem[- ]vind)/i;

interface LivroCard {
  id: string;
  titulo: string;
  autor: string | null;
  citacoes: number;
  ultimaData: string | null;
  contexto: string | null;
  capaUrl: string | null;
}

export default async function Home() {
  const emComum = await carregarEmComum();
  const [selos, livrosRes, podcastsRes, episodesRes, falasRes] = await Promise.all([
    estantesDoMenu().catch(() => []),
    todas((de, ate) =>
      supabase
        .from("livros")
        .select(
          "id, slug, titulo, autor, capa_url, episode_livros(episode_id, contexto, quem_citou, episodes(data, podcast_id))"
        )
        .eq("tipo", "livro") // filme/documentário/série citados ficam de fora
        .order("id")
        .range(de, ate)
    ),
    supabase.from("podcasts").select("id, nome, thumbnail", { count: "exact" }),
    supabase.from("episodes").select("podcast_id").eq("status", "done"),
    // candidatas à citação do dia: recomendação com a fala literal e o minuto
    todas((de, ate) =>
      supabase
        .from("episode_livros")
        .select(
          "citacao_literal, quem_citou, timestamp_seg, livros!inner(id, slug, titulo, autor, capa_url, tipo), episodes!inner(id, slug, ep_number, titulo, link_youtube, podcast_id)"
        )
        .eq("natureza", "recomenda")
        .eq("livros.tipo", "livro")
        .not("citacao_literal", "is", null)
        .not("timestamp_seg", "is", null)
        .order("episode_id")
        .order("livro_id")
        .range(de, ate)
    ),
  ]);

  // Podcast oculto (lib/podcasts) some de tudo: estantes, contagens e das
  // citações que fazem um livro aparecer.
  const visiveis = ((podcastsRes.data ?? []) as any[]).filter((p) =>
    podcastVisivel(p.nome)
  );
  const idsVisiveis = new Set(visiveis.map((p) => p.id));

  // Lança em vez de mostrar a mensagem: página que dá erro não entra no
  // cache, então a Vercel segue servindo a última versão boa (e o build
  // falha em vez de publicar a home quebrada). Em 07/11/2026 a mensagem de
  // timeout do Supabase ficou gravada na home.
  if (livrosRes.error) {
    throw new Error(`Erro ao carregar livros: ${livrosRes.error.message}`);
  }

  const livros: LivroCard[] = ((livrosRes.data ?? []) as any[])
    .map((livro: any) => {
      const rels: any[] = (livro.episode_livros ?? []).filter((r: any) =>
        idsVisiveis.has(r.episodes?.podcast_id)
      );
      const datas = rels
        .map((r) => r.episodes?.data)
        .filter((d: unknown): d is string => typeof d === "string");
      const ultimaData =
        datas.length > 0
          ? datas.reduce((a, b) => (a > b ? a : b))
          : null;
      // O contexto da citação mais recente — é ele que dá motivo pra clicar.
      const contexto =
        [...rels]
          .sort((a, b) => ((b.episodes?.data ?? "") > (a.episodes?.data ?? "") ? 1 : -1))
          .map((r) => r.contexto)
          .find((c: unknown): c is string => typeof c === "string" && c.length > 0) ??
        null;

      return {
        id: livro.id,
        titulo: livro.titulo,
        autor: livro.autor,
        citacoes: rels.length,
        ultimaData,
        contexto,
        capaUrl: livro.capa_url ?? null,
      };
    })
    .filter((l) => l.citacoes > 0);

  const totalLivros = livros.length;

  // Mural: as capas reais dos livros mais citados. O apresentador divulgando
  // o próprio livro no programa dele não conta (Protocols no Huberman Lab,
  // 4 Horas para o Corpo no Ferriss); citado por outro podcast, conta.
  const nomePodcast = new Map(visiveis.map((p) => [p.id, p.nome as string]));
  const mural: CapaMural[] = ((livrosRes.data ?? []) as any[])
    .filter((l) => l.capa_url && !livroDaCasa(l.autor))
    .map((l) => ({
      id: l.id as string,
      slug: (l.slug ?? null) as string | null,
      titulo: l.titulo as string,
      autor: l.autor as string | null,
      capaUrl: l.capa_url as string,
      n: ((l.episode_livros ?? []) as any[]).filter(
        (r) =>
          idsVisiveis.has(r.episodes?.podcast_id) &&
          !livroDaCasa(l.autor, nomePodcast.get(r.episodes?.podcast_id))
      ).length,
    }))
    .filter((l) => l.n > 0)
    .sort((a, b) => b.n - a.n || a.titulo.localeCompare(b.titulo))
    .slice(0, 40);

  // Baralho de citações: entre as falas que cabem bonitas na carta (nem
  // telegráficas nem um parágrafo), com capa e fora do livro da casa. A ordem
  // é um sorteio com o dia como semente: muda à meia-noite e é a mesma pra
  // todo mundo no dia. A primeira é a citação do dia; uma fala por livro.
  const dia = Math.floor(Date.now() / 86_400_000);
  const sorteio = (r: any) => hashTexto(`${dia}${r.episodes.id}${r.livros.id}`);
  const vistos = new Set<string>();
  const idsEmPortugues = new Set(
    visiveis.filter((p) => !PODCASTS_EM_INGLES.includes(p.nome)).map((p) => p.id)
  );
  const falas = ((falasRes.data ?? []) as any[])
    .filter(
      (r) =>
        idsEmPortugues.has(r.episodes?.podcast_id) &&
        r.livros?.capa_url &&
        !livroDaCasa(r.livros?.autor) &&
        r.citacao_literal.length >= 70 &&
        // a mesa tem a altura da fala mais longa: com 200 o botão de ouvir
        // caía pra fora da primeira tela no celular
        r.citacao_literal.length <= 170 &&
        !ABERTURA_DE_EPISODIO.test(r.citacao_literal)
    )
    .sort((a, b) => sorteio(a) - sorteio(b))
    .filter((r) => !vistos.has(r.livros.id) && vistos.add(r.livros.id))
    .slice(0, 20);
  const destaques: Destaque[] = falas.map((fala) => ({
    citacao: fala.citacao_literal.trim().replace(/^["“]|["”]$/g, ""),
    quem: fala.quem_citou ?? null,
    segundo: fala.timestamp_seg,
    linkYoutube: fala.episodes.link_youtube,
    livro: {
      id: fala.livros.id,
      slug: fala.livros.slug ?? null,
      titulo: fala.livros.titulo,
      autor: fala.livros.autor,
      capaUrl: fala.livros.capa_url,
    },
    episodio: {
      id: fala.episodes.id,
      slug: fala.episodes.slug ?? null,
      numero: fala.episodes.ep_number ?? null,
      titulo: fala.episodes.ep_number
        ? (fala.episodes.titulo as string).replace(/\s*\|[^|]*$/, "")
        : fala.episodes.titulo,
    },
  }));
  // As capas da faixa da newsletter: os livros citados mais recentemente,
  // capa real primeiro — é a amostra do que chega no e-mail.
  const recentes = [...livros]
    .filter((l) => l.capaUrl)
    .sort((a, b) => ((b.ultimaData ?? "") > (a.ultimaData ?? "") ? 1 : -1))
    .slice(0, 3);
  const totalEpisodes = ((episodesRes.data ?? []) as any[]).filter((e) =>
    idsVisiveis.has(e.podcast_id)
  ).length;
  // Uma estante por podcast: quantos livros ela tem e as capas dos mais
  // citados ali, pra prateleira já mostrar o que tem dentro.
  const estantes = visiveis
    .map((p) => {
      const daqui = ((livrosRes.data ?? []) as any[])
        .map((livro) => ({
          id: livro.id as string,
          slug: (livro.slug ?? null) as string | null,
          titulo: livro.titulo as string,
          autor: livro.autor as string | null,
          capaUrl: (livro.capa_url ?? null) as string | null,
          vezes: ((livro.episode_livros ?? []) as any[]).filter(
            (r) => r.episodes?.podcast_id === p.id
          ).length,
        }))
        .filter((l) => l.vezes > 0)
        // capa real primeiro: prateleira de monogramas não convida ninguém
        .sort(
          (a, b) =>
            Number(Boolean(b.capaUrl)) - Number(Boolean(a.capaUrl)) ||
            b.vezes - a.vezes
        );
      // Pódio da estante: 3 livros, 3 convidados, 3 autores. Mesmas regras
      // dos placares da página do podcast — o livro e os nomes de quem
      // apresenta ficam de fora da disputa.
      const citacoesDaqui = ((livrosRes.data ?? []) as any[]).flatMap((livro) =>
        ((livro.episode_livros ?? []) as any[])
          .filter((r) => r.episodes?.podcast_id === p.id)
          .map((r) => ({ livro, quem: (r.quem_citou ?? "").trim() }))
      );
      const conta = (chaves: string[]) => {
        const n = new Map<string, number>();
        for (const k of chaves) n.set(k, (n.get(k) ?? 0) + 1);
        return [...n.entries()]
          .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
          .slice(0, 3)
          .map(([nome, vezes]) => ({ nome, vezes }));
      };
      const podioLivros = [...daqui]
        .filter((l) => !livroDaCasa(l.autor, p.nome))
        .sort((x, y) => y.vezes - x.vezes || x.titulo.localeCompare(y.titulo))
        .slice(0, 3);
      const podioPessoas = conta(
        citacoesDaqui.map((c) => c.quem).filter((q) => q && !APRESENTADORES.includes(q))
      );
      const podioAutores = conta(
        citacoesDaqui
          .map((c) => c.livro.autor as string | null)
          .filter((a): a is string => Boolean(a) && !livroDaCasa(a, p.nome))
      );

      return {
        nome: p.nome as string,
        slug: slugify(p.nome),
        capa: (p.thumbnail ?? null) as string | null,
        total: daqui.length,
        // prateleira larga (estante única) comporta mais livros
        capas: daqui.slice(0, 12),
        podioLivros,
        podioPessoas,
        podioAutores,
      };
    })
    .filter((e) => e.total > 0)
    // A casa primeiro: o Os Sócios (em português) abre a lista, mesmo com
    // menos livros que o Ferriss. Depois, por tamanho.
    .sort(
      (a, b) =>
        Number(PODCASTS_EM_INGLES.includes(a.nome)) - Number(PODCASTS_EM_INGLES.includes(b.nome)) ||
        b.total - a.total
    );
  // Podcast publicado sai do "em breve" mesmo se esquecerem de tirar da lista
  const emBreve = ESTANTES_EM_BREVE.filter(
    (p) => !estantes.some((e) => e.nome.toLowerCase() === p.nome.toLowerCase())
  );

  return (
    <div className="-mt-6 sm:-mt-4">
      <MuralCapas capas={mural} />

      {/* Primeira tela: título, a carta da citação do dia e a busca. A carta
          é o diferencial (a fala e o minuto) e antes só aparecia depois de
          rolar uma tela inteira no celular, abaixo de um segundo título que
          repetia o primeiro. A newsletter desceu pra logo depois. */}
      {destaques.length > 0 ? (
        <BaralhoCitacoes
          falas={destaques}
          titulo={<Titulo livros={totalLivros} episodios={totalEpisodes} />}
          busca={<HomeSearch />}
        />
      ) : (
        <div className="text-center">
          <Titulo livros={totalLivros} episodios={totalEpisodes} />
          <div className="mt-6">
            <HomeSearch />
          </div>
        </div>
      )}

      <div className="max-w-3xl mx-auto mt-8 mb-14 sm:mt-12 sm:mb-16">
        <Newsletter variante="hero" capas={recentes} />
      </div>

      {/* A teia: o acervo inteiro num mapa. Vem antes dos rankings porque é
          o que mais impressiona de relance, e o cartão leva pra /teia. */}
      <ChamadaTeia />

      {/* O top 10 dos livros citados em todos os podcasts, já aberto: é o que
          só aparece juntando os programas, e chama mais atenção que um link */}
      {emComum.livros.length > 0 && (
        <Section
          id="livros-em-comum"
          title="Os livros que todo mundo cita"
          subtitle={`Os mais citados nos ${emComum.podcasts} podcasts juntos. Toque num livro pra ouvir o que cada programa disse.`}
        >
          <ol className="flex flex-col gap-2.5">
            {emComum.livros.slice(0, 10).map((l, i) => (
              <LinhaRanking key={l.id} l={l} i={i} entrada={i} />
            ))}
          </ol>
          <div className="flex justify-center mt-5">
            <Link
              href="/livros-em-comum"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-accent hover:bg-accent-hover text-on-accent text-sm font-semibold rounded-full transition-colors"
            >
              Ver o ranking completo · {emComum.livros.length} livros
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </Section>
      )}

      {/* Estantes — a porta de entrada: é por elas que se chega às páginas
          /podcast, que são o que cada programa tem motivo pra divulgar. */}
      {estantes.length > 0 && (
        <Section
          id="estantes"
          title="Estantes"
          subtitle="Os livros de cada podcast, na prateleira dele."
        >
          <div
            className={`grid grid-cols-1 gap-5 ${estantes.length > 1 ? "md:grid-cols-2" : ""}`}
          >
            {estantes.map((e) => (
              <div
                key={e.slug}
                className="p-5 sm:p-6 bg-card border border-border rounded-2xl"
              >
                <Link href={`/podcast/${e.slug}`} className="group block">
                  {/* Livros de pé sobre a prateleira */}
                  <div className="flex items-end gap-2 sm:gap-3 px-1">
                    {e.capas.map((l, i) => (
                      <BookCover
                        key={l.id}
                        titulo={l.titulo}
                        autor={l.autor}
                        capaUrl={l.capaUrl}
                        // Seis cabem no celular e em meia largura; os demais só
                        // entram quando a estante ocupa a linha inteira.
                        className={`flex-1 min-w-0 max-w-[84px] shadow-md rounded-b-none ${
                          i >= 6 ? (estantes.length > 1 ? "hidden" : "hidden md:block") : ""
                        }`}
                      />
                    ))}
                  </div>
                  <div className="h-2 rounded-sm bg-shelf shadow-[0_3px_6px_-2px_rgba(43,37,33,0.35)]" />

                  <div className="mt-5 flex items-center justify-between gap-4">
                    <div className="min-w-0 flex items-center gap-3 sm:gap-4">
                      <CapaPodcast capa={e.capa} className="w-14 sm:w-16 shrink-0 rounded-xl shadow-md" />
                      <div className="min-w-0">
                        <span className="block text-[10px] uppercase tracking-widest text-muted">
                          A estante de
                        </span>
                        <span className="block font-serif text-xl sm:text-2xl font-semibold leading-tight group-hover:underline">
                          {e.nome}
                        </span>
                        <SeloEstante estante={selos.find((s) => s.slug === e.slug)} className="mt-1" />
                      </div>
                    </div>
                    <span className="text-sm text-muted whitespace-nowrap">
                      {e.total} livros →
                    </span>
                  </div>
                </Link>

                {/* Pódio: o gosto da estante, cada item leva pra ela já filtrada.
                    Só no computador: no celular os três pódios faziam cada
                    estante ocupar mais de uma tela, e a página do podcast já
                    tem os placares completos. */}
                <div
                  className={`hidden md:grid grid-cols-1 gap-6 mt-6 pt-6 border-t border-border ${
                    estantes.length > 1 ? "" : "md:grid-cols-3"
                  }`}
                >
                  <Podio titulo="Livros mais citados">
                    {e.podioLivros.map((l, i) => (
                      <li key={l.id}>
                        <Link href={hrefLivro(l)} className="group flex items-center gap-3">
                          <Posicao i={i} />
                          <BookCover
                            titulo={l.titulo}
                            autor={l.autor}
                            capaUrl={l.capaUrl}
                            className="w-8 shrink-0 shadow-sm"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium leading-snug line-clamp-1 group-hover:underline">
                              {l.titulo}
                            </span>
                            <span className="block text-xs text-muted">{l.vezes} citações</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </Podio>
                  <Podio titulo="Quem mais cita">
                    {e.podioPessoas.map((pessoa, i) => (
                      <li key={pessoa.nome}>
                        <Link
                          href={`/podcast/${e.slug}?pessoa=${encodeURIComponent(pessoa.nome)}#todos-os-livros`}
                          className="group flex items-center gap-3"
                        >
                          <Posicao i={i} />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium leading-snug truncate group-hover:underline">
                              {pessoa.nome}
                            </span>
                            <span className="block text-xs text-muted">{pessoa.vezes} citações</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </Podio>
                  <Podio titulo="Autores que voltam">
                    {e.podioAutores.map((autor, i) => (
                      <li key={autor.nome}>
                        <Link
                          href={`/podcast/${e.slug}?q=${encodeURIComponent(autor.nome)}#todos-os-livros`}
                          className="group flex items-center gap-3"
                        >
                          <Posicao i={i} />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium leading-snug truncate group-hover:underline">
                              {autor.nome}
                            </span>
                            <span className="block text-xs text-muted">{autor.vezes} citações</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </Podio>
                </div>
              </div>
            ))}
          </div>

          {/* As próximas estantes: prateleira vazia, sem link pra página
              nenhuma; o convite é a newsletter, que avisa quando abrir. */}
          {emBreve.length > 0 && (
            <div className="mt-5 p-5 sm:p-6 bg-card border border-dashed border-border rounded-2xl">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="font-serif text-lg sm:text-xl font-semibold">
                  Chegando às estantes
                </h3>
                <a href="#newsletter" className="text-sm text-muted hover:text-foreground hover:underline">
                  Te aviso por e-mail quando abrirem →
                </a>
              </div>
              <ul className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-5">
                {emBreve.map((p) => (
                  <li key={p.nome} className="min-w-0">
                    <div className="relative">
                      <CapaPodcast capa={p.capa} className="w-full rounded-xl shadow-md opacity-80" />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-background/90 text-[10px] uppercase tracking-widest text-foreground">
                        Em breve
                      </span>
                    </div>
                    <span className="mt-2 block text-sm font-medium leading-snug truncate">{p.nome}</span>
                    <span className="block text-xs text-muted truncate">{p.apresentador}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

/** Os números são o que só o Podlibris tem; "O que ler em seguida" serviria
 *  pra qualquer site de livros. */
function Titulo({ livros, episodios }: { livros: number; episodios: number }) {
  return (
    // centralizado enquanto a carta vem embaixo; à esquerda quando vira coluna
    <h1 className="font-serif text-[1.75rem] sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight leading-[1.12] text-balance text-center lg:text-left">
      <NumberTicker value={livros} /> livros citados em{" "}
      <span className="whitespace-nowrap">
        <NumberTicker value={episodios} delay={0.1} /> episódios.
      </span>{" "}
      <span className="italic text-muted">Cada um com a fala e o minuto exato.</span>
    </h1>
  );
}

/** FNV-1a: espalha textos parecidos, pro sorteio do dia não seguir a ordem. */
function hashTexto(texto: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}


function Section({
  id,
  title,
  subtitle,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    // scroll-mt: o menu fixo não pode cobrir o título ao vir pelo "Estante"
    <section id={id} className="mb-14 scroll-mt-20">
      <div className="mb-6">
        <h2 className="font-serif text-2xl font-semibold tracking-tight mb-1">{title}</h2>
        <p className="text-sm text-muted">{subtitle}</p>
      </div>
      {children}
    </section>
  );
}

function Podio({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted mb-3">
        {titulo}
      </h3>
      <ol className="flex flex-col gap-3">{children}</ol>
    </div>
  );
}
