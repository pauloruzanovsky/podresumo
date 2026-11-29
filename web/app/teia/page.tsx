import type { Metadata } from "next";
import { metadataDaTeia } from "@/lib/teiaCartoes";

// Só muda com deploy novo: os números vêm do retrato do build (lib/teia.ts) e
// o grafo é arquivo estático em public/teia (scripts/teia.mjs).
export const revalidate = false;

export function generateMetadata(): Metadata {
  return metadataDaTeia("pt");
}

/** A tela é o layout (app/teia/layout.tsx). */
export default function TeiaPage() {
  return null;
}
