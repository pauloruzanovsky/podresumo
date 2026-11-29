import LinguaDaPagina from "@/components/LinguaDaPagina";
import Teia from "@/components/Teia";
import { metaTeia } from "@/lib/teia";

/**
 * A teia em inglês: /en/graph. É a mesma tela de /teia com os textos em
 * inglês (lib/teiaTextos) e outro grafo, só com os podcasts em inglês
 * (scripts/teia.mjs grava em public/teia/en). Como em app/teia, a tela mora
 * no layout e as páginas só dão o título e o cartão de compartilhar.
 *
 * É a única parte do site em inglês por enquanto: os cartões daqui não levam
 * às páginas de livro, episódio e pessoa, que são em português.
 */
export default function GraphLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <LinguaDaPagina lang="en" />
      <Teia meta={metaTeia("en")} idioma="en" />
      {children}
    </>
  );
}
