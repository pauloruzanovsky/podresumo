import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Link de confirmação da newsletter, assinado em vez de guardado: o e-mail só
 * entra na lista do Resend depois do clique, então não há tabela de pendentes.
 * Vale por 7 dias. Configurar: NEWSLETTER_SEGREDO no .env.local e na Vercel.
 *
 * O link também leva a língua da inscrição: quem se inscreve pela teia em
 * inglês (/en/graph) vai pra outra lista (RESEND_SEGMENT_ID_EN) e recebe a
 * edição em inglês. O formato antigo, sem língua, é português.
 */
const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;

export type IdiomaNewsletter = "pt" | "en";

function assina(conteudo: string, segredo: string): string {
  return createHmac("sha256", segredo).update(conteudo).digest("base64url");
}

/** `email.validade.assinatura` em português; `email.validade.en.assinatura` em inglês. */
export function criaToken(email: string, segredo: string, idioma: IdiomaNewsletter = "pt"): string {
  const base = `${Buffer.from(email).toString("base64url")}.${Date.now() + VALIDADE_MS}`;
  const conteudo = idioma === "en" ? `${base}.en` : base;
  return `${conteudo}.${assina(conteudo, segredo)}`;
}

/**
 * A língua que o link diz ter, sem conferir a assinatura: serve só pra
 * escolher em que língua mostrar a página (inclusive a de link expirado).
 */
export function idiomaDoToken(token: string): IdiomaNewsletter {
  const partes = token.split(".");
  return partes.length === 4 && partes[2] === "en" ? "en" : "pt";
}

/** O e-mail e a língua do token, ou null se a assinatura não bate ou o prazo passou. */
export function leToken(token: string, segredo: string): { email: string; idioma: IdiomaNewsletter } | null {
  const partes = token.split(".");
  const assinatura = partes.pop();
  const idioma = idiomaDoToken(token);
  if (!assinatura || partes.length !== (idioma === "en" ? 3 : 2)) return null;
  const [email, validade] = partes;
  if (!email || !validade) return null;
  // a língua entra na assinatura: trocar ".en" à mão invalida o link
  const esperada = Buffer.from(assina(partes.join("."), segredo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !timingSafeEqual(esperada, recebida)) return null;
  if (Number(validade) < Date.now()) return null;
  return { email: Buffer.from(email, "base64url").toString(), idioma };
}
