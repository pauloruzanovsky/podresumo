import Teia from "@/components/Teia";
import { metaTeia } from "@/lib/teia";

/**
 * A teia mora no layout, não na página: /teia e /teia/livro/<slug> (o
 * endereço de um ponto) são a mesma tela, e ir de um pro outro não pode
 * desmontar e remontar 10 mil pontos. As páginas daqui só dão o título e o
 * cartão de WhatsApp; quem lê o endereço e abre o ponto é o componente.
 */
export default function TeiaLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Teia meta={metaTeia()} />
      {children}
    </>
  );
}
