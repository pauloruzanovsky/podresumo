import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { COR_CREME, COR_OURO } from "@/components/Logo";
import { capaOg, iconeOg, OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og";
import { SITE_NAME } from "@/lib/site";
import { grafoTeia, pontoDaTeia, svgDoPonto } from "@/lib/teia";
import { FUNDO_TEIA, urlDaCapa } from "@/lib/teiaComum";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Um ponto da teia do Podlibris, com seus fios";
// cartão só muda com deploy novo (a teia é gerada no build)
export const revalidate = false;
// lista vazia: o cartão é desenhado na primeira visita e guardado
export async function generateStaticParams() {
  return [];
}

const ROTULO = { livro: "Na teia", episodio: "Na teia", pessoa: "A teia de" };
/** Quantas capas entram no cartão de um episódio ou de uma pessoa. */
const MAX_CAPAS = 7;

function encurta(texto: string, max: number) {
  return texto.length > max ? texto.slice(0, max - 1).trimEnd() + "…" : texto;
}

/**
 * Cartão de um ponto da teia: o livro (ou o episódio, ou a pessoa) com os
 * fios dele, do jeito que aparece na tela, e as capas por cima. É o que chega
 * no WhatsApp quando alguém compartilha a vista.
 */
export default async function Image({ params }: { params: Promise<{ tipo: string; slug: string }> }) {
  const { tipo, slug } = await params;
  const p = pontoDaTeia(tipo, slug);
  if (!p) notFound();
  const g = grafoTeia();

  const lado = 630;
  const desenho = svgDoPonto(p, lado);
  const teia = `data:image/svg+xml;base64,${Buffer.from(desenho.svg).toString("base64")}`;

  // Livro: a capa dele, grande, no meio dos fios. Episódio e pessoa: as capas
  // dos livros mais citados entre os dela. Capa que falhar fica de fora.
  const unico = p.centro?.tipo === "l";
  const escolhidos = unico
    ? [p.centro!.i]
    : [...p.livros].sort((a, b) => g.livros[b][7] - g.livros[a][7]).slice(0, MAX_CAPAS);
  const capas = (
    await Promise.all(
      escolhidos.map(async (i) => {
        const url = urlDaCapa(g.livros[i][5]);
        // a capa local (/capas/...) não tem endereço fora do site
        const dados = url && url.startsWith("http") ? await capaOg(url) : null;
        return dados ? { i, dados } : null;
      })
    )
  ).filter((c): c is { i: number; dados: string } => c !== null);
  const altura = unico ? 190 : 96;
  const largura = Math.round(altura * 0.66);
  const esquerda = 1200 - lado;

  const tamanho = p.titulo.length > 60 ? 44 : p.titulo.length > 34 ? 54 : 66;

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
        <img src={teia} width={lado} height={lado} style={{ position: "absolute", left: esquerda, top: 0 }} />
        {/* do menos pro mais citado: a capa mais importante fica por cima */}
        {[...capas].reverse().map(({ i, dados }) => {
          const [x, y] = desenho.doLivro(i);
          return (
            <img
              key={i}
              src={dados}
              width={largura}
              height={altura}
              style={{
                position: "absolute",
                left: Math.round(esquerda + x - largura / 2),
                top: Math.round(Math.min(630 - altura - 8, Math.max(8, y - altura / 2))),
                objectFit: "cover",
                border: `3px solid ${COR_OURO}`,
                borderRadius: 4,
              }}
            />
          );
        })}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: 590,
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
              {ROTULO[p.tipo]}
            </div>
            <div
              style={{
                display: "flex",
                fontSize: tamanho,
                fontWeight: 700,
                lineHeight: 1.1,
                letterSpacing: -1.5,
              }}
            >
              {encurta(p.titulo, 90)}
            </div>
            <div style={{ display: "flex", fontSize: 30, color: "#b8b4a4", marginTop: 22, lineHeight: 1.3 }}>
              {p.linha}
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
