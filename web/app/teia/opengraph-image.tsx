import { ImageResponse } from "next/og";
import { COR_CREME, COR_OURO } from "@/components/Logo";
import { iconeOg, OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";
import { SITE_NAME } from "@/lib/site";
import { metaTeia, previaTeia, svgDaTeia } from "@/lib/teia";
import { FUNDO_TEIA } from "@/lib/teiaComum";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "A teia do Podlibris: livros e episódios ligados por citações";
// cartão só muda com deploy novo (a teia é gerada no build)
export const revalidate = false;

/**
 * Cartão da teia: a própria teia, desenhada com as posições do build. É o
 * único cartão escuro do site, como a página. O SVG entra como imagem porque
 * o satori não aguenta 10 mil elementos soltos, mas o renderizador de imagem
 * dele (resvg) desenha o SVG pronto sem esforço.
 *
 * Peso: com os 15 mil fios o PNG passava de 1 MB (linha fina e translúcida não
 * comprime) e o WhatsApp costuma ignorar imagem acima de ~600 KB. Por isso só
 * os fios dos livros mais citados (as "estrelas"), sem os 5 mil livros citados
 * uma vez só e com a teia inteira num canto: ~350 KB. Antes de pôr mais
 * detalhe, medir o arquivo.
 */
export default function Image() {
  const m = metaTeia();
  const n = (v: number) => v.toLocaleString("pt-BR");
  const lado = 660;
  const teia = `data:image/svg+xml;base64,${Buffer.from(
    svgDaTeia(previaTeia(), { lado, fundo: null, grauMinimo: 100, opacidadeFios: 0.32, semFolhas: true })
  ).toString("base64")}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: FUNDO_TEIA,
          color: COR_CREME,
        }}
      >
        <img
          src={teia}
          width={lado}
          height={lado}
          style={{ position: "absolute", left: 560, top: -15 }}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: 600,
            height: "100%",
            padding: "60px 0 56px 68px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontSize: 26,
                letterSpacing: 5,
                textTransform: "uppercase",
                color: COR_OURO,
                marginBottom: 20,
              }}
            >
              A teia
            </div>
            <div
              style={{
                display: "flex",
                fontSize: 66,
                fontWeight: 700,
                lineHeight: 1.08,
                letterSpacing: -2,
              }}
            >
              {`${n(m.livros)} livros e ${n(m.episodios)} episódios, ligados.`}
            </div>
            <div style={{ display: "flex", fontSize: 32, color: "#b8b4a4", marginTop: 24, lineHeight: 1.3 }}>
              Cada fio é uma citação, com a fala e o minuto.
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 28, fontWeight: 700 }}>
            {iconeOg(56, COR_CREME)}
            <span>{SITE_NAME}</span>
          </div>
        </div>
      </div>
    ),
    OG_SIZE
  );
}
