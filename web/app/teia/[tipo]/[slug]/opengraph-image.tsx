import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";
import { cartaoDoPonto } from "@/lib/teiaCartoes";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Um ponto da teia do Podlibris, com seus fios";
// cartão só muda com deploy novo (a teia é gerada no build)
export const revalidate = false;
// lista vazia: o cartão é desenhado na primeira visita e guardado
export async function generateStaticParams() {
  return [];
}

/** O desenho mora em lib/teiaCartoes, junto com o da versão em inglês. */
export default async function Image({ params }: { params: Promise<{ tipo: string; slug: string }> }) {
  const { tipo, slug } = await params;
  return cartaoDoPonto("pt", tipo, slug);
}
