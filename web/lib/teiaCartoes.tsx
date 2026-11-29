import { ImageResponse } from "next/og";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { COR_CREME, COR_OURO } from "@/components/Logo";
import { capaOg, iconeOg, OG_SIZE } from "@/lib/og";
import { SITE_NAME } from "@/lib/site";
import { grafoTeia, metaTeia, pontoDaTeia, previaTeia, svgDaTeia, svgDoPonto } from "@/lib/teia";
import { FUNDO_TEIA, urlDaCapa } from "@/lib/teiaComum";
import { textosTeia, tipoDaRota, type IdiomaTeia } from "@/lib/teiaTextos";

/**
 * Título, descrição e cartão de compartilhar das páginas da teia, nas duas
 * línguas: app/teia (o site) e app/en/graph (a versão em inglês) só chamam
 * daqui com o idioma. O que muda entre elas são os textos (lib/teiaTextos) e
 * o grafo (o em inglês só tem os podcasts em inglês).
 */

const LOCAL_OG = { pt: "pt_BR", en: "en_US" } as const;
/** As duas versões apontam uma pra outra, pra o Google mostrar a da língua de quem busca. */
const LINGUAS = { "pt-BR": "/teia", en: "/en/graph" };

export function metadataDaTeia(idioma: IdiomaTeia): Metadata {
  const m = metaTeia(idioma);
  const t = textosTeia(idioma);
  const titulo = t.pagina.titulo;
  const descricao = t.pagina.descricao(m.livros, m.episodios, m.podcasts.length, m.citacoes);
  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: t.rota.base, languages: LINGUAS },
    openGraph: { type: "website", locale: LOCAL_OG[idioma], title: titulo, description: descricao, url: t.rota.base },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

/**
 * O endereço de um ponto: /teia/livro/<slug> ou /en/graph/book/<slug>. Fora
 * do Google de propósito (noindex) e fora do sitemap: são 10 mil endereços
 * que repetem as páginas de livro, episódio e pessoa, e robô visitando cada
 * um gastaria função e cache da Vercel à toa.
 */
export function metadataDoPonto(idioma: IdiomaTeia, tipoNoEndereco: string, slug: string): Metadata {
  const t = textosTeia(idioma);
  const p = pontoDaTeia(tipoDaRota(t, tipoNoEndereco), slug, idioma);
  if (!p) return { title: t.pagina.rotulo };
  const titulo = t.pagina.doPonto(p.tipo, p.titulo);
  const descricao = t.pagina.descricaoDoPonto(p.linha);
  return {
    title: titulo,
    description: descricao,
    robots: { index: false, follow: true },
    alternates: { canonical: t.rota.base },
    openGraph: {
      type: "website",
      locale: LOCAL_OG[idioma],
      title: titulo,
      description: descricao,
      url: `${t.rota.base}/${tipoNoEndereco}/${slug}`,
    },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

/** O ponto existe? As páginas usam pra responder 404. */
export function temPonto(idioma: IdiomaTeia, tipoNoEndereco: string, slug: string) {
  return Boolean(pontoDaTeia(tipoDaRota(textosTeia(idioma), tipoNoEndereco), slug, idioma));
}

function Moldura({ lado, children }: { lado: number; children: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: lado,
        height: "100%",
        padding: "60px 0 56px 68px",
      }}
    >
      {children}
      <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 28, fontWeight: 700 }}>
        {iconeOg(56, COR_CREME)}
        <span>{SITE_NAME}</span>
      </div>
    </div>
  );
}

const FAIXA = {
  display: "flex",
  fontSize: 26,
  letterSpacing: 5,
  textTransform: "uppercase",
  color: COR_OURO,
  marginBottom: 20,
} as const;
const TELA = {
  width: "100%",
  height: "100%",
  display: "flex",
  position: "relative",
  background: FUNDO_TEIA,
  color: COR_CREME,
} as const;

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
export function cartaoDaTeia(idioma: IdiomaTeia) {
  const m = metaTeia(idioma);
  const t = textosTeia(idioma).pagina;
  const lado = 660;
  // a teia em inglês é menor: a mesma régua de "estrela" deixaria poucos fios
  const grauMinimo = idioma === "en" ? 80 : 100;
  const teia = `data:image/svg+xml;base64,${Buffer.from(
    svgDaTeia(previaTeia(idioma), { lado, fundo: null, grauMinimo, opacidadeFios: 0.32, semFolhas: true })
  ).toString("base64")}`;

  return new ImageResponse(
    (
      <div style={TELA}>
        <img src={teia} width={lado} height={lado} style={{ position: "absolute", left: 560, top: -15 }} />
        <Moldura lado={600}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={FAIXA}>{t.rotulo}</div>
            <div style={{ display: "flex", fontSize: 66, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2 }}>
              {t.chamada(m.livros, m.episodios)}
            </div>
            <div style={{ display: "flex", fontSize: 32, color: "#b8b4a4", marginTop: 24, lineHeight: 1.3 }}>
              {t.linha}
            </div>
          </div>
        </Moldura>
      </div>
    ),
    OG_SIZE
  );
}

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
export async function cartaoDoPonto(idioma: IdiomaTeia, tipoNoEndereco: string, slug: string) {
  const t = textosTeia(idioma);
  const p = pontoDaTeia(tipoDaRota(t, tipoNoEndereco), slug, idioma);
  if (!p) notFound();
  const g = grafoTeia(idioma);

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
      <div style={TELA}>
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
        <Moldura lado={590}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={FAIXA}>{t.pagina.rotuloDoPonto(p.tipo)}</div>
            <div style={{ display: "flex", fontSize: tamanho, fontWeight: 700, lineHeight: 1.1, letterSpacing: -1.5 }}>
              {encurta(p.titulo, 90)}
            </div>
            <div style={{ display: "flex", fontSize: 30, color: "#b8b4a4", marginTop: 22, lineHeight: 1.3 }}>
              {p.linha}
            </div>
          </div>
        </Moldura>
      </div>
    ),
    OG_SIZE
  );
}
