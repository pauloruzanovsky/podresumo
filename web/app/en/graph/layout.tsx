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
 *
 * O botão da newsletter só aparece quando a lista em inglês existe no Resend
 * (RESEND_SEGMENT_ID_EN): sem ela a inscrição não teria onde entrar. No
 * servidor local aparece sempre, pra dar pra ver.
 */
export default function GraphLayout({ children }: { children: React.ReactNode }) {
  const newsletter = Boolean(process.env.RESEND_SEGMENT_ID_EN) || process.env.NODE_ENV === "development";
  return (
    <>
      <LinguaDaPagina lang="en" />
      <Teia meta={metaTeia("en")} idioma="en" newsletter={newsletter} />
      {children}
    </>
  );
}
