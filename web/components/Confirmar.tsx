import Link from "next/link";
import type { IdiomaNewsletter } from "@/lib/confirmacao";

/**
 * A página do link de confirmação da newsletter, nas duas línguas:
 * /confirmar (português) e /en/confirm (inglês, de quem se inscreveu pela
 * teia em inglês). O botão posta em /api/confirmar, que devolve pra cá com
 * `?estado=`.
 */
const TEXTOS = {
  pt: {
    mensagens: {
      ok: {
        titulo: "Inscrição confirmada.",
        texto: "Na próxima edição, os livros da semana chegam no seu e-mail.",
      },
      expirado: {
        titulo: "Esse link expirou.",
        texto: "Inscreva-se de novo no site pra receber um link novo.",
      },
      erro: {
        titulo: "Não deu pra confirmar agora.",
        texto: "Tente de novo em instantes pelo link do e-mail.",
      },
    },
    volta: { href: "/", texto: "Voltar pro site" },
    titulo: "Falta um clique.",
    texto: "Confirme pra receber os livros da semana no seu e-mail.",
    botao: "Confirmar inscrição",
  },
  en: {
    mensagens: {
      ok: {
        titulo: "You're subscribed.",
        texto: "The week's books will land in your inbox with the next issue.",
      },
      expirado: {
        titulo: "This link has expired.",
        texto: "Subscribe again on the site to get a new one.",
      },
      erro: {
        titulo: "We couldn't confirm right now.",
        texto: "Try again in a moment using the link in the email.",
      },
    },
    volta: { href: "/en/graph", texto: "Back to the graph" },
    titulo: "One click to go.",
    texto: "Confirm to get the week's books in your inbox.",
    botao: "Confirm subscription",
  },
};

export default function Confirmar({
  idioma,
  token,
  estado,
}: {
  idioma: IdiomaNewsletter;
  token?: string;
  estado?: string;
}) {
  const t = TEXTOS[idioma];
  const mensagens: Record<string, { titulo: string; texto: string }> = t.mensagens;
  const mensagem = estado ? (mensagens[estado] ?? mensagens.erro) : null;

  return (
    <main className="max-w-md mx-auto px-4 py-16 text-center">
      {mensagem ? (
        <>
          <h1 className="font-serif text-2xl font-semibold">{mensagem.titulo}</h1>
          <p className="text-muted mt-2">{mensagem.texto}</p>
          <Link href={t.volta.href} className="inline-block mt-6 text-sm underline">
            {t.volta.texto}
          </Link>
        </>
      ) : (
        <>
          <h1 className="font-serif text-2xl font-semibold">{t.titulo}</h1>
          <p className="text-muted mt-2">{t.texto}</p>
          {/* botão em vez de confirmar ao abrir: ver /api/confirmar */}
          <form action="/api/confirmar" method="post" className="mt-6">
            <input type="hidden" name="t" value={token ?? ""} />
            <button
              type="submit"
              className="px-5 py-2.5 text-sm bg-accent hover:bg-accent-hover text-on-accent font-semibold rounded-full transition-colors"
            >
              {t.botao}
            </button>
          </form>
        </>
      )}
    </main>
  );
}
