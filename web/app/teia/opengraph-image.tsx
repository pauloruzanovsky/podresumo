import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";
import { cartaoDaTeia } from "@/lib/teiaCartoes";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A teia do Podlibris: livros e episódios ligados por citações";
// cartão só muda com deploy novo (a teia é gerada no build)
export const revalidate = false;

/** O desenho mora em lib/teiaCartoes, junto com o da versão em inglês. */
export default function Image() {
  return cartaoDaTeia("pt");
}
