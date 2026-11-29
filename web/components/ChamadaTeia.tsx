import Link from "next/link";
import PreviaTeia from "@/components/PreviaTeia";
import { metaTeia } from "@/lib/teia";
import { FUNDO_TEIA } from "@/lib/teiaComum";

/**
 * A chamada da teia na home: um cartão escuro (como a própria teia, nos dois
 * temas: `data-theme="dark"` vale só aqui dentro) com a teia se movendo devagar
 * atrás do texto. O cartão inteiro é o link.
 */
export default function ChamadaTeia() {
  let m;
  try {
    m = metaTeia();
  } catch {
    // sem a teia gerada (scripts/teia.mjs), a home segue sem a chamada
    return null;
  }
  const n = (v: number) => v.toLocaleString("pt-BR");

  return (
    <section className="mb-14">
      <Link
        href="/teia"
        data-theme="dark"
        className="group relative block overflow-hidden rounded-3xl border border-border text-foreground"
        style={{ background: FUNDO_TEIA }}
      >
        {/* maior que a moldura: desliza sem mostrar as bordas */}
        <PreviaTeia
          versao={m.versao}
          className="absolute w-[150%] sm:w-[64%] left-[-25%] sm:left-auto sm:right-[-7%] top-[-34%] sm:top-1/2 sm:-mt-[32%]"
        />
        {/* o escuro que segura o texto: de baixo pra cima no celular (a teia
            fica no alto), da esquerda pra direita no computador (fica ao lado).
            A cor é a de FUNDO_TEIA. */}
        <div className="relative flex flex-col justify-end sm:justify-center min-h-[400px] sm:min-h-[360px] p-7 sm:p-10 bg-[linear-gradient(to_top,#07110d_10%,#07110db3_40%,transparent_72%)] sm:bg-[linear-gradient(to_right,#07110d_28%,#07110d99_50%,transparent_72%)]">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-accent-light">A teia</p>
          <h2 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight leading-tight mt-2 max-w-md">
            Todos os livros e episódios, ligados.
          </h2>
          <p className="text-sm text-foreground/75 leading-relaxed mt-3 max-w-md">
            {n(m.livros)} livros e {n(m.episodios)} episódios de {m.podcasts.length} podcasts num mapa só.
            Cada fio é uma citação: toque num ponto e ouça o minuto.
          </p>
          <span className="mt-5 inline-flex self-start items-center gap-2 px-5 py-2.5 bg-accent group-hover:bg-accent-hover text-on-accent text-sm font-semibold rounded-full transition-colors">
            Explorar a teia
            <span aria-hidden="true">→</span>
          </span>
        </div>
      </Link>
    </section>
  );
}
