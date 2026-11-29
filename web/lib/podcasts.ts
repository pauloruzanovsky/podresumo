import { unstable_cache } from "next/cache";
import { slugify } from "@/lib/slug";
import { supabase } from "@/lib/dados";

// Podcasts ocultos, em inglês e autores "da casa" moram em lib/casa.mjs: o script da
// teia (scripts/teia.mjs) lê as mesmas listas no Node, antes do build.
import { AUTORES_DA_CASA, PODCASTS_EM_INGLES, PODCASTS_OCULTOS, livroDaCasa } from "./casa.mjs";

export { PODCASTS_EM_INGLES, PODCASTS_OCULTOS, livroDaCasa };

/**
 * Pra onde vão os links genéricos de "livros" (menu, busca da home, volta da
 * página do livro). Com um podcast só no site, a estante dele É o acervo — a
 * antiga /biblioteca era a mesma lista sem o contexto do programa. Quando
 * voltar a haver mais de um podcast, a biblioteca (no histórico do git, até o
 * commit 905162b) volta como catálogo que cruza todos.
 */
export const ESTANTE_PRINCIPAL = "/podcast/os-socios";
export const TODOS_OS_LIVROS = `${ESTANTE_PRINCIPAL}#todos-os-livros`;
/** A lista de estantes, na home: é pra onde vai o "Estante" do menu. */
export const ESTANTES = "/#estantes";

/** Quem apresenta cada programa: a busca leva o nome do host ao podcast. */
export const HOSTS: Record<string, string[]> = {
  "Os Sócios Podcast": ["Bruno Perini", "Malu Perini"],
  "Modern Wisdom": ["Chris Williamson"],
  "The Tim Ferriss Show": ["Tim Ferriss"],
  "Huberman Lab": ["Andrew Huberman"],
  "Market Makers": ["Thiago Salomão"],
  "The Knowledge Project": ["Shane Parrish"],
  Founders: ["David Senra"],
};

/** Quem apresenta fica de fora dos placares de quem mais cita. */
export const APRESENTADORES = [
  ...AUTORES_DA_CASA,
  "Tim Ferriss",
  "Andrew Huberman",
  "Thiago Salomão",
  "Shane Parrish",
  "David Senra",
];

export function podcastVisivel(nome?: string | null): boolean {
  return Boolean(nome) && !PODCASTS_OCULTOS.includes(nome as string);
}

/**
 * Estantes anunciadas que ainda não têm episódio no banco: aparecem na home
 * como "chegando", sem página própria (não há link pra estante vazia). Ao
 * publicar o podcast, tirar daqui: a estante de verdade toma o lugar.
 * Capa: a mesma busca da Apple Podcasts de `flows/capas_podcasts`.
 */
export interface EstanteEmBreve {
  nome: string;
  apresentador: string;
  capa: string;
}

export const ESTANTES_EM_BREVE: EstanteEmBreve[] = [
  {
    nome: "Primocast",
    apresentador: "Thiago Nigro",
    capa: "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/74/e6/42/74e64223-1639-a713-931f-5a824b7bb3a8/mza_7184285444775230214.jpg/600x600bb.jpg",
  },
];

/**
 * Podcasts que a rotina semanal acompanha: entram na lista quando a rotina
 * passa a baixá-los. Os demais são uma seleção de episódios, e o selo diz isso.
 */
const ACOMPANHADOS = ["Os Sócios Podcast"];

export interface EstanteDoMenu {
  nome: string;
  slug: string;
  capa: string | null;
  episodios: number;
  acompanhada: boolean;
  /** "Atualizada até o #322" ou "Seleção de 5 episódios". */
  selo: string;
}

/** Vem do último episódio no banco: o selo não fica dizendo que está em dia
 *  se a rotina parar de rodar. */
async function seloAcompanhada(podcastId: string) {
  const { data } = await supabase
    .from("episodes")
    .select("ep_number, data")
    .eq("podcast_id", podcastId)
    .eq("status", "done")
    .order("data", { ascending: false })
    .limit(1);
  const ultimo = data?.[0];
  if (ultimo?.ep_number) return `Atualizada até o #${ultimo.ep_number}`;
  const dia = ultimo?.data
    ? new Date(`${ultimo.data}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })
    : null;
  return dia ? `Atualizada até ${dia}` : "Atualizada";
}

/**
 * As estantes do menu, do maior acervo pro menor. Roda em toda página, por
 * isso o cache: podcast novo não entra todo dia.
 */
export const estantesDoMenu = unstable_cache(
  async (): Promise<EstanteDoMenu[]> => {
    const { data, error } = await supabase
      .from("podcasts")
      .select("id, nome, thumbnail, episodes(count)")
      .eq("episodes.status", "done");
    if (error) throw new Error(error.message);
    const estantes = await Promise.all(
      ((data ?? []) as any[])
        .filter((p) => podcastVisivel(p.nome) && p.episodes?.[0]?.count > 0)
        .map(async (p) => {
          const episodios = p.episodes[0].count as number;
          const acompanhada = ACOMPANHADOS.includes(p.nome);
          return {
            nome: p.nome as string,
            slug: slugify(p.nome),
            capa: (p.thumbnail ?? null) as string | null,
            episodios,
            acompanhada,
            selo: acompanhada
              ? await seloAcompanhada(p.id)
              : `Seleção de ${episodios} ${episodios === 1 ? "episódio" : "episódios"}`,
          };
        })
    );
    return estantes.sort((a, b) => b.episodios - a.episodios);
  },
  ["estantes-do-menu"],
  { revalidate: false, tags: ["dados"] }
);
