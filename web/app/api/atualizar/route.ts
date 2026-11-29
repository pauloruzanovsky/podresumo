import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

/**
 * O pipeline chama aqui depois de gravar livros novos (coleta do lote,
 * capas, fusão de duplicados). As páginas ficam 1 dia em cache; isto marca
 * todas como velhas, e a próxima visita de cada uma já mostra o livro novo.
 *
 * Configurar: ATUALIZAR_SEGREDO na Vercel e no pipeline/.env (mesmo valor).
 */
export async function POST(req: Request) {
  const segredo = process.env.ATUALIZAR_SEGREDO;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  // Ninguém chama esta rota desde 08/11/2026: o dado novo entra com deploy
  // (flows.atualizar_site). Os índices (busca, pessoas, menu) saíram do
  // unstable_cache e moram na memória da instância (lib/umaVez), então a
  // etiqueta "dados" já não marca nada; fica só a limpeza das páginas.
  revalidateTag("dados", { expire: 0 });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
