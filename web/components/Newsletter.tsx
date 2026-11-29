"use client";

import { useState } from "react";
import BookCover from "@/components/BookCover";

interface CapaRecente {
  id: string;
  titulo: string;
  autor: string | null;
  capaUrl: string | null;
}

/**
 * Inscrição na newsletter semanal (os livros novos citados na semana).
 *
 * "cartao": bloco com título, no meio do conteúdo (estante, livro).
 * "hero": faixa compacta logo abaixo da busca da home, com as capas dos
 *         livros mais recentes — mostra o que chega no e-mail.
 * "rodape": versão compacta, presente em todas as páginas.
 * "teia": dentro do balão que o botão "Newsletter" abre na teia, que cobre a
 *         tela inteira e esconde o rodapé. Sem caixa própria: o balão é a caixa.
 */
export interface TextosNewsletter {
  /** Título e linha de apoio: só a variante "teia" usa (as outras têm os seus). */
  titulo: string;
  texto: string;
  campo: string;
  exemplo: string;
  enviar: string;
  enviando: string;
  okTitulo: string;
  okTexto: string;
  erro: string;
  semConexao: string;
}

const EM_PORTUGUES: TextosNewsletter = {
  titulo: "Os livros novos, toda semana",
  texto: "Um e-mail por semana, com a fala de quem citou e o minuto pra ouvir.",
  campo: "Seu e-mail",
  exemplo: "seu@email.com",
  enviar: "Quero receber",
  enviando: "Enviando…",
  okTitulo: "Quase lá — confira seu e-mail.",
  okTexto: "Mandamos um link de confirmação. A inscrição só vale depois do clique.",
  erro: "Não deu pra inscrever agora. Tente de novo.",
  semConexao: "Sem conexão. Tente de novo.",
};

export default function Newsletter({
  variante = "cartao",
  capas = [],
  idioma = "pt",
  textos: t = EM_PORTUGUES,
}: {
  variante?: "cartao" | "hero" | "rodape" | "teia";
  capas?: CapaRecente[];
  /**
   * A língua da inscrição: "en" só na teia em inglês (/en/graph), que passa
   * também os `textos` (lib/teiaTextos). Vai no pedido, e daí pro e-mail de
   * confirmação e pra lista em que o contato entra (app/api/inscrever).
   */
  idioma?: "pt" | "en";
  textos?: TextosNewsletter;
}) {
  const [email, setEmail] = useState("");
  const [site, setSite] = useState(""); // armadilha pra robô
  const [estado, setEstado] = useState<"livre" | "enviando" | "ok" | "erro">("livre");
  const [erro, setErro] = useState("");

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setEstado("enviando");
    setErro("");
    try {
      const r = await fetch("/api/inscrever", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, site, idioma }),
      });
      const dados = await r.json().catch(() => ({}));
      if (r.ok && dados.ok) {
        setEstado("ok");
      } else {
        setEstado("erro");
        setErro(dados.erro ?? t.erro);
      }
    } catch {
      setEstado("erro");
      setErro(t.semConexao);
    }
  }

  const rodape = variante === "rodape";
  const hero = variante === "hero";
  const teia = variante === "teia";

  if (estado === "ok") {
    return (
      <div
        className={
          rodape
            ? "text-xs"
            : teia
              ? "pr-8"
              : hero
              ? "bg-card border border-border rounded-2xl p-4 sm:p-5 text-left"
              : "bg-card border border-border rounded-2xl p-6 sm:p-7"
        }
      >
        <p
          className={
            rodape
              ? "text-foreground"
              : hero || teia
                ? "font-serif text-lg font-semibold"
                : "font-serif text-xl font-semibold"
          }
        >
          {t.okTitulo}
        </p>
        <p className={`text-muted ${rodape ? "" : "text-sm mt-1"}`}>{t.okTexto}</p>
      </div>
    );
  }

  const formulario = (
    // na faixa da home, sempre numa linha: a faixa precisa caber na primeira tela
    <form onSubmit={enviar} className={`flex ${hero || teia ? "flex-row" : "flex-col sm:flex-row"} gap-2`}>
      <label className="sr-only" htmlFor={`email-${variante}`}>
        {t.campo}
      </label>
      <input
        id={`email-${variante}`}
        type="email"
        required
        autoComplete="email"
        // na teia o balão abre por um toque no botão: o campo já vem pronto pra digitar
        autoFocus={teia}
        placeholder={t.exemplo}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        // na teia, 16px no celular: abaixo disso o iPhone dá zoom na página ao focar
        className={`flex-1 min-w-0 px-4 ${rodape ? "py-2 text-xs" : teia ? "py-2 text-base sm:text-sm" : "py-2.5 text-sm"} ${teia ? "bg-background focus:border-accent/60 select-text" : "bg-card focus:border-foreground/30"} border border-border rounded-full outline-none placeholder:text-muted/50`}
      />
      {/* fora da tela: só robô preenche */}
      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        value={site}
        onChange={(e) => setSite(e.target.value)}
        className="absolute -left-[9999px] w-px h-px"
      />
      <button
        type="submit"
        disabled={estado === "enviando"}
        className={`${rodape ? "px-4 py-2 text-xs" : teia ? "px-4 py-2 text-sm" : "px-5 py-2.5 text-sm"} bg-accent hover:bg-accent-hover text-on-accent font-semibold rounded-full transition-colors disabled:opacity-60 whitespace-nowrap`}
      >
        {estado === "enviando" ? t.enviando : t.enviar}
      </button>
    </form>
  );

  if (hero) {
    return (
      // id: destino do "Te aviso por e-mail" da home; scroll-mt pro menu fixo
      // não cobrir a faixa
      <section
        id="newsletter"
        aria-label="Newsletter semanal"
        className="bg-card border border-border rounded-2xl p-4 sm:p-5 text-left scroll-mt-24"
      >
        <div className="flex flex-col md:flex-row md:items-center gap-4">
          <div className="flex items-center gap-4 min-w-0 md:flex-1">
            {capas.length > 0 && (
              // capas sobrepostas, como livros recém-chegados na mesa
              <div className="flex shrink-0 -space-x-3" aria-hidden="true">
                {capas.slice(0, 3).map((l, i) => (
                  <BookCover
                    key={l.id}
                    titulo={l.titulo}
                    autor={l.autor}
                    capaUrl={l.capaUrl}
                    className={`w-9 sm:w-10 shadow-md ring-2 ring-card ${
                      i === 1 ? "-translate-y-1" : ""
                    }`}
                  />
                ))}
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-semibold leading-tight md:whitespace-nowrap">
                Os livros novos, toda semana
              </h2>
              <p className="text-xs sm:text-sm text-muted mt-0.5 leading-snug">
                Um e-mail por semana, com a fala de quem citou e o minuto pra ouvir.
              </p>
            </div>
          </div>
          <div className="md:w-80 shrink-0">{formulario}</div>
        </div>
        {estado === "erro" && <p className="text-sm text-erro mt-2" role="alert">{erro}</p>}
      </section>
    );
  }

  if (teia) {
    return (
      <div>
        {/* pr-8: o botão de fechar do balão fica no canto */}
        <p className="font-serif text-lg font-semibold leading-tight pr-8">{t.titulo}</p>
        <p className="text-xs text-muted mt-1 mb-3 leading-snug">{t.texto}</p>
        {formulario}
        {estado === "erro" && <p className="text-xs text-erro mt-2" role="alert">{erro}</p>}
      </div>
    );
  }

  if (rodape) {
    return (
      <div className="w-full max-w-sm">
        <p className="text-xs font-semibold text-foreground mb-2">Os livros novos, toda semana</p>
        {formulario}
        {estado === "erro" && <p className="text-xs text-erro mt-1.5" role="alert">{erro}</p>}
      </div>
    );
  }

  return (
    <section className="bg-card border border-border rounded-2xl p-6 sm:p-8 my-12 sm:my-16">
      <div className="max-w-xl">
        <h2 className="font-serif text-2xl font-semibold tracking-tight">
          Os livros novos, toda semana
        </h2>
        <p className="text-sm text-muted mt-2 leading-relaxed">
          Um e-mail por semana com os livros citados nos episódios novos — a fala
          de quem citou e o minuto pra ouvir. Sem spam; dá pra sair quando quiser.
        </p>
        <div className="mt-5">{formulario}</div>
        {estado === "erro" && <p className="text-sm text-erro mt-2" role="alert">{erro}</p>}
        <p className="text-[11px] text-muted mt-3">
          Ao se inscrever, você aceita receber esse e-mail semanal. Seu endereço
          não é compartilhado.
        </p>
      </div>
    </section>
  );
}
