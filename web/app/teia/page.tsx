import type { Metadata } from "next";
import { metaTeia } from "@/lib/teia";

// Só muda com deploy novo: os números vêm do retrato do build (lib/teia.ts) e
// o grafo é arquivo estático em public/teia (scripts/teia.mjs).
export const revalidate = false;

export function generateMetadata(): Metadata {
  const m = metaTeia();
  const n = (v: number) => v.toLocaleString("pt-BR");
  const titulo = "A teia: todos os livros e episódios, ligados";
  const descricao =
    `${n(m.livros)} livros e ${n(m.episodios)} episódios de ${m.podcasts.length} podcasts, ` +
    `ligados por ${n(m.citacoes)} citações. Toque num ponto pra ver a fala e o minuto.`;
  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: "/teia" },
    openGraph: { type: "website", title: titulo, description: descricao, url: "/teia" },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

/** A tela é o layout (app/teia/layout.tsx). */
export default function TeiaPage() {
  return null;
}
