import { carregarAcervoSemanal } from "@/lib/acervoSemanal";

/**
 * O acervo inteiro da estante da home (lib/estanteSemanal), como arquivo
 * estático gerado no build: o navegador só baixa quando a pessoa pede semanas
 * antigas, o último ano ou "sempre". Estático, não conta escrita de cache na
 * Vercel; muda com o deploy, como o resto do site.
 */
export const dynamic = "force-static";
export const revalidate = false;

export async function GET() {
  return Response.json(await carregarAcervoSemanal());
}
