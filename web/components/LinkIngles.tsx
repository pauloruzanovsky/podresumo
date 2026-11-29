"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * "English" no menu do topo, só nas páginas que têm versão em inglês: por
 * enquanto, a teia (/teia leva a /en/graph). É o caminho de volta de quem
 * clicou em "Português" lá. Leva sempre à teia inteira, não ao mesmo ponto:
 * livro citado só em podcast brasileiro não existe na teia em inglês.
 */
export default function LinkIngles() {
  if (!usePathname().startsWith("/teia")) return null;
  return (
    <Link
      href="/en/graph"
      hrefLang="en"
      lang="en"
      title="English version"
      className="px-2 sm:px-3 py-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-foreground transition-colors"
    >
      {/* no celular o menu já está cheio: só a sigla */}
      <span className="sm:hidden">EN</span>
      <span className="hidden sm:inline">English</span>
    </Link>
  );
}
