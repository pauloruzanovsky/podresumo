"use client";

import { usePathname } from "next/navigation";

/**
 * Escolhe entre duas versões de um pedaço do layout pela língua da página:
 * tudo sob /en é inglês, o resto é português. O layout raiz é um só e não
 * sabe o endereço, então quem decide é este componente, no navegador e no
 * servidor (as duas versões chegam prontas como propriedade).
 */
export default function PorIdioma({ pt, en }: { pt: React.ReactNode; en: React.ReactNode }) {
  return usePathname().startsWith("/en") ? en : pt;
}
