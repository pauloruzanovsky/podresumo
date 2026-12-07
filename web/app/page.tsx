import { supabase } from "@/lib/dados";
import { podcastVisivel } from "@/lib/podcasts";
import HomeSearch from "@/components/HomeSearch";
import Newsletter from "@/components/Newsletter";
import { NumberTicker } from "@/components/ui/number-ticker";
import ChamadaTeia from "@/components/ChamadaTeia";
import EstanteSemanal from "@/components/EstanteSemanal";
import { carregarAcervoSemanal } from "@/lib/acervoSemanal";
import { capaDe, recorte, semanaDe, semanas } from "@/lib/estanteSemanal";

// Sem prazo: o site lê o retrato do banco tirado no build (lib/dados.ts), então
// os dados só mudam com deploy novo, que já zera o cache. Remontar a cada dia
// só gastava CPU e ISR writes com robôs (cota da Vercel estourada em nov/2026).
export const revalidate = false;

/** Quantas semanas (as mais recentes do acervo) vão embutidas na página; as
 *  mais antigas vêm de /estante.json quando a pessoa pede. */
const SEMANAS_EMBUTIDAS = 8;

/**
 * A home é a estante: os livros de todos os podcasts, semana a semana, com o
 * filtro por podcast e por período (pedido do Paulo em 07/12/2026). Saíram a
 * citação do dia (o baralho), o mural de capas, o ranking dos mais citados
 * (virou o "Sempre" da estante) e os cartões de cada podcast (o menu
 * "Estantes" continua levando a cada um).
 */
export default async function Home() {
  const [acervo, episodesRes, podcastsRes] = await Promise.all([
    carregarAcervoSemanal(),
    supabase.from("episodes").select("podcast_id").eq("status", "done"),
    supabase.from("podcasts").select("id, nome"),
  ]);

  const idsVisiveis = new Set(
    ((podcastsRes.data ?? []) as any[]).filter((p) => podcastVisivel(p.nome)).map((p) => p.id)
  );
  const totalEpisodes = ((episodesRes.data ?? []) as any[]).filter((e) =>
    idsVisiveis.has(e.podcast_id)
  ).length;

  // As semanas recentes contam a partir da última semana com livro, não do
  // dia do build: com a rotina parada, a home ainda abre cheia.
  let ultimoDia = 0;
  for (const l of acervo.livros) ultimoDia = Math.max(ultimoDia, l[4][1] ?? 0);
  const inicial = recorte(acervo, semanaDe(ultimoDia) - 7 * (SEMANAS_EMBUTIDAS - 1));

  // As capas da faixa da newsletter: os livros da semana mais recente.
  const recentes = (semanas(inicial, new Set())[0]?.livros ?? [])
    .map((l) => inicial.livros[l.i])
    .filter((l) => l[3])
    .slice(0, 3)
    .map(([ref, titulo, autor, capa]) => ({ id: ref, slug: ref, titulo, autor, capaUrl: capaDe(capa) }));

  return (
    <div className="-mt-6 sm:-mt-4">
      <div className="text-center max-w-3xl mx-auto pt-4 sm:pt-6">
        <Titulo livros={acervo.livros.length} episodios={totalEpisodes} />
        <div className="mt-5 sm:mt-6">
          <HomeSearch />
        </div>
      </div>

      {/* A estante unificada, logo na primeira tela. O id é o destino do
          "Estantes" do menu (lib/podcasts: ESTANTES). */}
      <section id="estantes" className="mt-8 sm:mt-10 mb-14 scroll-mt-14">
        <h2 className="sr-only">Os livros citados, semana a semana</h2>
        <EstanteSemanal inicial={inicial} />
      </section>

      <div className="max-w-3xl mx-auto mb-14 sm:mb-16">
        <Newsletter variante="hero" capas={recentes} />
      </div>

      {/* A teia: o acervo inteiro num mapa. */}
      <ChamadaTeia />
    </div>
  );
}

/** Os números são o que só o Podlibris tem; "O que ler em seguida" serviria
 *  pra qualquer site de livros. */
function Titulo({ livros, episodios }: { livros: number; episodios: number }) {
  return (
    <h1 className="font-serif text-[1.6rem] sm:text-4xl font-semibold tracking-tight leading-[1.15] text-balance">
      <NumberTicker value={livros} /> livros citados em{" "}
      <span className="whitespace-nowrap">
        <NumberTicker value={episodios} delay={0.1} /> episódios.
      </span>{" "}
      <span className="italic text-muted">Cada um com a fala e o minuto exato.</span>
    </h1>
  );
}
