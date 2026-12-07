import { supabase, todas } from "@/lib/dados";
import { COR_RESERVA, CORES_PODCAST } from "@/lib/casa.mjs";
import { PODCASTS_EM_INGLES, livroDaCasa, podcastVisivel } from "@/lib/podcasts";
import { slugify } from "@/lib/slug";
import { umaVez } from "@/lib/umaVez";
import {
  diaDe,
  encurtaCapa,
  type AcervoSemanal,
  type LivroCompacto,
  type PodcastDaEstante,
} from "@/lib/estanteSemanal";

const CURTOS: Record<string, string> = {
  "Os Sócios Podcast": "Os Sócios",
  "The Tim Ferriss Show": "Tim Ferriss",
  "The Knowledge Project": "Knowledge Project",
};

/**
 * O acervo inteiro da estante unificada (lib/estanteSemanal): só livros (filme
 * e série citados ficam de fora), só podcasts visíveis, e sem o livro do
 * apresentador citado no próprio programa, que é divulgação e não indicação
 * (as mesmas regras dos rankings).
 */
export const carregarAcervoSemanal = umaVez(async (): Promise<AcervoSemanal> => {
  const [podcastsRes, livrosRes] = await Promise.all([
    supabase.from("podcasts").select("id, nome"),
    todas((de, ate) =>
      supabase
        .from("livros")
        .select("id, slug, titulo, autor, capa_url, episode_livros(episode_id, episodes(data, podcast_id))")
        .eq("tipo", "livro")
        .order("id")
        .range(de, ate)
    ),
  ]);
  // Lança em vez de mostrar estante vazia: página com erro não entra no
  // cache e o build falha em vez de publicar a home quebrada.
  if (podcastsRes.error) throw new Error(`Erro ao carregar podcasts: ${podcastsRes.error.message}`);
  if (livrosRes.error) throw new Error(`Erro ao carregar livros: ${livrosRes.error.message}`);

  // A ordem das cores (casa.mjs) é a dos filtros: português primeiro.
  const ordemCor = Object.keys(CORES_PODCAST);
  const visiveis = ((podcastsRes.data ?? []) as any[])
    .filter((p) => podcastVisivel(p.nome))
    .sort(
      (a, b) =>
        (ordemCor.indexOf(a.nome) + 1 || 99) - (ordemCor.indexOf(b.nome) + 1 || 99) ||
        a.nome.localeCompare(b.nome)
    );
  const posicao = new Map<string, number>(visiveis.map((p, k) => [p.id, k]));
  const podcasts: PodcastDaEstante[] = visiveis.map((p, k) => ({
    nome: p.nome,
    curto: CURTOS[p.nome] ?? p.nome,
    slug: slugify(p.nome),
    cor: CORES_PODCAST[p.nome as keyof typeof CORES_PODCAST] ?? COR_RESERVA[k % COR_RESERVA.length],
    pt: !PODCASTS_EM_INGLES.includes(p.nome),
  }));

  const livros: LivroCompacto[] = [];
  for (const l of (livrosRes.data ?? []) as any[]) {
    const cit: [number, number][] = [];
    for (const r of (l.episode_livros ?? []) as any[]) {
      const pod = posicao.get(r.episodes?.podcast_id);
      const data = r.episodes?.data;
      if (pod === undefined || typeof data !== "string") continue;
      if (livroDaCasa(l.autor, podcasts[pod].nome)) continue;
      cit.push([pod, diaDe(data)]);
    }
    if (!cit.length) continue;
    cit.sort((a, b) => b[1] - a[1]);
    livros.push([l.slug || l.id, l.titulo, l.autor ?? null, encurtaCapa(l.capa_url ?? null), cit.flat()]);
  }

  // ordem fixa: mesmos dados, mesmo arquivo
  livros.sort((a, b) => a[0].localeCompare(b[0]));
  return { podcasts, livros, desde: 0 };
});
