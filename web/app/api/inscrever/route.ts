import { NextResponse } from "next/server";
import { criaToken, type IdiomaNewsletter } from "@/lib/confirmacao";
import { SITE_URL } from "@/lib/site";

/**
 * Inscrição na newsletter semanal. O formulário do site posta aqui e daqui
 * sai o e-mail de confirmação (dupla confirmação, exigida pela LGPD). O
 * endereço só entra na lista do Resend em /api/confirmar, depois do clique.
 * A chave da API fica só no servidor.
 *
 * Configurar: RESEND_API_KEY e NEWSLETTER_SEGREDO no .env.local e na Vercel.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REMETENTE = "Podlibris <livros@newsletter.podlibris.com>";

/** O e-mail de confirmação e os avisos de erro, na língua de quem se inscreve. */
const TEXTOS = {
  pt: {
    pagina: "/confirmar",
    assunto: "Confirme sua inscrição no Podlibris",
    chamada: "Falta um clique pra receber os livros citados nos podcasts, toda semana",
    botao: "Confirmar inscrição",
    ignore: "Se não foi você, ignore este e-mail: sem o clique, nada acontece.",
    semConfiguracao: "A newsletter ainda não está configurada.",
    muitasTentativas: "Muitas tentativas. Tente de novo daqui a alguns minutos.",
    emailInvalido: "Esse e-mail não parece válido.",
    falhou: "Não deu pra inscrever agora. Tente de novo em instantes.",
  },
  en: {
    pagina: "/en/confirm",
    assunto: "Confirm your Podlibris subscription",
    chamada: "One click to get the books mentioned on the podcasts, every week",
    botao: "Confirm subscription",
    ignore: "If this wasn't you, just ignore this email: nothing happens without the click.",
    semConfiguracao: "The newsletter isn't set up yet.",
    muitasTentativas: "Too many attempts. Try again in a few minutes.",
    emailInvalido: "That email doesn't look right.",
    falhou: "We couldn't sign you up right now. Try again in a moment.",
  },
};

/**
 * Freio contra robô: sem ele, um script mandava e-mail do nosso domínio pra
 * qualquer endereço, quantas vezes quisesse, gastando a cota do Resend (a
 * mesma da newsletter) e a reputação do remetente. Fica na memória da função,
 * então vale por instância: segura laço simples, não ataque distribuído. A
 * regra de rate limit no Firewall da Vercel é a trava de verdade.
 */
const JANELA_MS = 10 * 60 * 1000;
const POR_IP = 5; // pedidos de um IP por janela
const vistosIp = new Map<string, number[]>();
const vistosEmail = new Map<string, number>(); // último envio pra cada endereço

function passou(ip: string, agora: number): boolean {
  if (vistosIp.size > 5000) vistosIp.clear();
  const recentes = (vistosIp.get(ip) ?? []).filter((t) => agora - t < JANELA_MS);
  recentes.push(agora);
  vistosIp.set(ip, recentes);
  return recentes.length > POR_IP;
}

export async function POST(req: Request) {
  // o formulário manda JSON; exigir isso obriga um site de fora a passar pelo
  // preflight de CORS, que ele não passa
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, erro: "Pedido inválido." }, { status: 415 });
  }

  let dados: { email?: string; site?: string; idioma?: string };
  try {
    dados = await req.json();
  } catch {
    return NextResponse.json({ ok: false, erro: "Pedido inválido." }, { status: 400 });
  }

  // A teia em inglês (/en/graph) manda "en": o e-mail de confirmação, os
  // avisos de erro e a lista em que o contato entra passam a ser os em inglês.
  const idioma: IdiomaNewsletter = dados.idioma === "en" ? "en" : "pt";
  const t = TEXTOS[idioma];

  const chave = process.env.RESEND_API_KEY;
  const segredo = process.env.NEWSLETTER_SEGREDO;
  // sem a lista em inglês não há pra onde mandar a confirmação: melhor avisar
  // aqui do que deixar a pessoa clicar num link que vai dar erro
  const semLista = idioma === "en" && !process.env.RESEND_SEGMENT_ID_EN;
  if (!chave || !segredo || semLista) {
    return NextResponse.json({ ok: false, erro: t.semConfiguracao }, { status: 503 });
  }

  const agora = Date.now();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "sem-ip";
  if (passou(ip, agora)) {
    return NextResponse.json({ ok: false, erro: t.muitasTentativas }, { status: 429 });
  }

  // `site` é um campo escondido: humano não preenche, robô sim.
  if (dados.site) return NextResponse.json({ ok: true });

  const email = (dados.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) {
    return NextResponse.json({ ok: false, erro: t.emailInvalido }, { status: 400 });
  }

  // mesmo endereço de novo dentro da janela: o link anterior ainda vale, então
  // responde que deu certo sem mandar outro e-mail. A língua entra na chave:
  // quem já assina em português pode pedir a edição em inglês em seguida.
  const visto = `${idioma}:${email}`;
  const ultimo = vistosEmail.get(visto);
  if (ultimo && agora - ultimo < JANELA_MS) return NextResponse.json({ ok: true });
  if (vistosEmail.size > 5000) vistosEmail.clear();
  vistosEmail.set(visto, agora);

  const link = `${SITE_URL}${t.pagina}?t=${criaToken(email, segredo, idioma)}`;
  const resposta = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: REMETENTE,
      to: [email],
      subject: t.assunto,
      text: `${t.chamada}:\n\n${link}\n\n${t.ignore}`,
      html: `<div style="background:#ffffff;padding:32px 24px;font-family:Georgia,serif;color:#2b2521;"><p style="font-size:21px;font-weight:bold;color:#0f2e24;margin:0 0 16px;">Podlibris</p><p style="font-size:17px;line-height:1.5;margin:0 0 22px;">${t.chamada}.</p><p style="margin:0 0 22px;"><a href="${link}" style="background:#0f2e24;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:bold;">${t.botao}</a></p><p style="font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#6b6155;margin:0;">${t.ignore}</p></div>`,
    }),
  });

  if (!resposta.ok) {
    vistosEmail.delete(visto); // não mandou: a próxima tentativa tem que mandar
    console.error("resend", resposta.status, (await resposta.text()).slice(0, 300));
    return NextResponse.json({ ok: false, erro: t.falhou }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
