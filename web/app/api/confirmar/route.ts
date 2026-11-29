import { NextResponse } from "next/server";
import { idiomaDoToken, leToken } from "@/lib/confirmacao";
import { SITE_URL } from "@/lib/site";

/**
 * Segundo passo da dupla confirmação: o botão da página /confirmar posta
 * aqui, e só então o e-mail entra na lista. É POST de propósito: filtros de
 * e-mail abrem os links das mensagens, e um GET confirmaria sozinho.
 *
 * A língua vem no link (lib/confirmacao): inscrição em inglês entra na lista
 * RESEND_SEGMENT_ID_EN e volta pra /en/confirm.
 */
export async function POST(req: Request) {
  const chave = process.env.RESEND_API_KEY;
  const segredo = process.env.NEWSLETTER_SEGREDO;

  const form = await req.formData();
  const token = String(form.get("t") ?? "");
  const idioma = idiomaDoToken(token);
  const pagina = idioma === "en" ? "/en/confirm" : "/confirmar";
  const volta = (estado: string) => NextResponse.redirect(`${SITE_URL}${pagina}?estado=${estado}`, 303);

  const segmento = idioma === "en" ? process.env.RESEND_SEGMENT_ID_EN : process.env.RESEND_SEGMENT_ID;
  if (!chave || !segredo || !segmento) return volta("erro");

  const lido = leToken(token, segredo);
  if (!lido) return volta("expirado");
  const { email } = lido;

  const headers = { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" };
  const criado = await fetch("https://api.resend.com/contacts", {
    method: "POST",
    headers,
    body: JSON.stringify({ email, unsubscribed: false, segments: [{ id: segmento }] }),
  });
  if (!criado.ok) {
    // quem já estava na base (e talvez tenha saído) volta pela confirmação nova
    const alvo = `https://api.resend.com/contacts/${encodeURIComponent(email)}`;
    const atualizado = await fetch(alvo, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ unsubscribed: false }),
    });
    const noSegmento = await fetch(`${alvo}/segments/${segmento}`, { method: "POST", headers });
    if (!atualizado.ok || !noSegmento.ok) {
      console.error("resend", criado.status, atualizado.status, noSegmento.status);
      return volta("erro");
    }
  }
  return volta("ok");
}
