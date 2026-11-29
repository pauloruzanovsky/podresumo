import type { Metadata } from "next";
import { metadataDaTeia } from "@/lib/teiaCartoes";

// Só muda com deploy novo, como /teia.
export const revalidate = false;

export function generateMetadata(): Metadata {
  return metadataDaTeia("en");
}

/** A tela é o layout (app/en/graph/layout.tsx). */
export default function GraphPage() {
  return null;
}
