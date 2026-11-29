import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";
import { cartaoDaTeia } from "@/lib/teiaCartoes";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "The Podlibris graph: books and podcast episodes linked by mentions";
// cartão só muda com deploy novo (a teia é gerada no build)
export const revalidate = false;

/** O cartão que aparece no Twitter e no WhatsApp quando alguém cola /en/graph. */
export default function Image() {
  return cartaoDaTeia("en");
}
