import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { metadataDoPonto, temPonto } from "@/lib/teiaCartoes";

// Cada ponto entra no cache na primeira visita e fica até o próximo deploy,
// como as páginas de livro.
export const revalidate = false;
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ tipo: string; slug: string }> };

/**
 * O endereço de um ponto da teia: /teia/livro/<slug>, /teia/episodio/<slug>
 * ou /teia/pessoa/<slug>. É o link que o botão de compartilhar manda, com
 * título e cartão de WhatsApp próprios (opengraph-image.tsx, ao lado). A tela
 * é a mesma teia, já aberta no ponto. Noindex e fora do sitemap: o motivo
 * está em lib/teiaCartoes.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tipo, slug } = await params;
  return metadataDoPonto("pt", tipo, slug);
}

export default async function PontoDaTeiaPage({ params }: Props) {
  const { tipo, slug } = await params;
  if (!temPonto("pt", tipo, slug)) notFound();
  // a tela é o layout (app/teia/layout.tsx), que lê o endereço
  return null;
}
