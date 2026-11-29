import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { metadataDoPonto, temPonto } from "@/lib/teiaCartoes";

// Cada ponto entra no cache na primeira visita e fica até o próximo deploy.
export const revalidate = false;
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ tipo: string; slug: string }> };

/**
 * O endereço de um ponto da teia em inglês: /en/graph/book/<slug>,
 * /en/graph/episode/<slug> ou /en/graph/person/<slug> (os nomes estão em
 * lib/teiaTextos, `rota`). Como em app/teia/[tipo]/[slug]: noindex, fora do
 * sitemap, com cartão de compartilhar próprio.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tipo, slug } = await params;
  return metadataDoPonto("en", tipo, slug);
}

export default async function GraphPointPage({ params }: Props) {
  const { tipo, slug } = await params;
  if (!temPonto("en", tipo, slug)) notFound();
  // a tela é o layout (app/en/graph/layout.tsx), que lê o endereço
  return null;
}
