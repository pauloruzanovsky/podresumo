import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pontoDaTeia } from "@/lib/teia";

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
 * é a mesma teia, já aberta no ponto.
 *
 * Fora do Google de propósito (noindex) e fora do sitemap: são 10 mil
 * endereços que repetem as páginas de livro, episódio e pessoa, e robô
 * visitando cada um gastaria função e cache da Vercel à toa.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tipo, slug } = await params;
  const p = pontoDaTeia(tipo, slug);
  if (!p) return { title: "A teia" };
  const titulo = p.tipo === "pessoa" ? `A teia de ${p.titulo}` : `${p.titulo}, na teia`;
  const descricao = `${p.linha} Veja os fios na teia do Podlibris, com a fala e o minuto de cada citação.`;
  const endereco = `/teia/${p.tipo}/${slug}`;
  return {
    title: titulo,
    description: descricao,
    robots: { index: false, follow: true },
    alternates: { canonical: "/teia" },
    openGraph: { type: "website", title: titulo, description: descricao, url: endereco },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

export default async function PontoDaTeiaPage({ params }: Props) {
  const { tipo, slug } = await params;
  if (!pontoDaTeia(tipo, slug)) notFound();
  // a tela é o layout (app/teia/layout.tsx), que lê o endereço
  return null;
}
