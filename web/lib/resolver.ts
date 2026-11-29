import { supabase } from "@/lib/dados";
import { ehUuid } from "@/lib/links";

/**
 * Erro do banco (timeout, cota de disco) vira exceção, não "não achei": um
 * notFound() aqui entraria no cache como 404 por um dia. Exceção não entra,
 * e a Vercel segue servindo a última versão boa.
 */
function falhou(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(`Supabase: ${res.error.message}`);
}

/**
 * Traduz o pedaço da URL (slug ou id antigo) pro registro. As páginas de
 * livro e episódio aceitam os dois: o slug é o endereço de hoje; o id é o de
 * links que já circularam antes dos slugs existirem, e redireciona.
 */
export async function resolverLivro(
  param: string
): Promise<{ id: string; slug: string | null } | null> {
  const porSlug = await supabase.from("livros").select("id, slug").eq("slug", param).maybeSingle();
  falhou(porSlug);
  if (porSlug.data) return porSlug.data;
  if (!ehUuid(param)) return slugAbsorvido(param);
  const porId = await supabase.from("livros").select("id, slug").eq("id", param).maybeSingle();
  falhou(porId);
  return porId.data ?? null;
}

/** O mesmo slug que `pipeline/flows/preencher_slugs.py` gera (slug_texto). */
function slugDoPipeline(texto: string) {
  const t = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return t.length > 80 ? t.slice(0, 80).replace(/-[^-]*$/, "") : t;
}

let absorvidos: Map<string, { id: string; slug: string | null }> | null = null;

/**
 * Endereço de um livro que foi fundido em outro (`normalize_livros`): a linha
 * dele some do banco e o slug ia junto, virando 404. O título dele fica em
 * `titulo_alt` do livro que ficou; daqui sai de volta o slug que ele tinha
 * (título, título-autor ou título-N, como o pipeline gera), e a página
 * redireciona pro endereço atual.
 *
 * Em 28/11/2026 foram 700 fusões de uma vez (pares PT/EN como "Zero to One" e
 * "De Zero a Um"). Slug que ainda é de um livro vivo nunca chega aqui.
 */
async function slugAbsorvido(param: string) {
  if (!absorvidos) {
    const mapa = new Map<string, { id: string; slug: string | null }>();
    for (let de = 0; ; de += 1000) {
      const { data, error } = await supabase
        .from("livros")
        .select("id, slug, titulo, autor, titulo_alt")
        .eq("tipo", "livro")
        .order("id")
        .range(de, de + 999);
      if (error) throw new Error(`Supabase: ${error.message}`);
      for (const l of (data ?? []) as any[]) {
        // O título atual também: quando fica a entrada mais citada com o
        // título da outra ("Zero to One" vira "De Zero a Um" e mantém o slug
        // zero-to-one), o endereço que some é justamente o do título atual.
        for (const titulo of [...((l.titulo_alt ?? []) as string[]), l.titulo as string]) {
          const base = slugDoPipeline(titulo);
          if (!base) continue;
          const chaves = [base, ...[2, 3, 4].map((n) => `${base}-${n}`)];
          if (l.autor) chaves.push(`${base}-${slugDoPipeline(l.autor)}`);
          // o primeiro que chegar fica: dois livros com o mesmo título antigo é raro
          for (const chave of chaves) if (!mapa.has(chave)) mapa.set(chave, { id: l.id, slug: l.slug });
        }
      }
      if (!data || data.length < 1000) break;
    }
    absorvidos = mapa;
  }
  return absorvidos.get(param) ?? null;
}

export async function resolverEpisodio(
  param: string
): Promise<{ id: string; slug: string | null } | null> {
  const porSlug = await supabase.from("episodes").select("id, slug").eq("slug", param).maybeSingle();
  falhou(porSlug);
  if (porSlug.data) return porSlug.data;
  // id do episódio é o id do vídeo no YouTube (11 caracteres)
  const porId = await supabase.from("episodes").select("id, slug").eq("id", param).maybeSingle();
  falhou(porId);
  return porId.data ?? null;
}
