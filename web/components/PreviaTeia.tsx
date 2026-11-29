"use client";

import { useEffect, useRef } from "react";
import type { PreviaTeia as Previa } from "@/lib/teia";
import { COR_PONTE, urlDaCapa } from "@/lib/teiaComum";

/**
 * A teia em miniatura, pra chamada da home: pontos, fios e as capas dos livros
 * mais citados, sem texto nem toque. Desenha uma vez num canvas
 * (public/teia/previa.json, ~90 KB comprimido) e quem a move devagar é o CSS
 * (.teia-deriva), então não gasta bateria redesenhando. Ela não gira: com as
 * capas, girar deixaria os livros de cabeça pra baixo.
 *
 * Só baixa quando a chamada chega perto da tela: quem não rola a home até
 * ali não paga por ela.
 */
export default function PreviaTeia({ versao, className = "" }: { versao: string; className?: string }) {
  const tela = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = tela.current;
    if (!canvas) return;
    let vivo = true;

    async function desenha() {
      const r = await fetch(`/teia/previa.json?v=${versao}`);
      if (!r.ok || !vivo || !canvas) return;
      const p: Previa = await r.json();
      if (!vivo) return;
      // quadrado, maior que a moldura, que corta as sobras
      const lado = Math.min(1500, Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1)));
      canvas.width = lado;
      canvas.height = lado;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const k = lado / p.quadro;
      const cor = (codigo: number) => (codigo === 15 ? COR_PONTE : p.cores[codigo % 16]);

      // fios: um traçado por podcast
      const porCor = new Map<number, Path2D>();
      for (let a = 0; a < p.fios.length; a += 2) {
        const i = p.fios[a] * 4;
        const j = p.fios[a + 1] * 3;
        const c = p.eps[j + 2];
        let caminho = porCor.get(c);
        if (!caminho) porCor.set(c, (caminho = new Path2D()));
        caminho.moveTo(p.livros[i] * k, p.livros[i + 1] * k);
        caminho.lineTo(p.eps[j] * k, p.eps[j + 1] * k);
      }
      ctx.lineWidth = Math.max(0.5, lado / 2200);
      ctx.globalAlpha = 0.16;
      for (const [c, caminho] of porCor) {
        ctx.strokeStyle = cor(c);
        ctx.stroke(caminho);
      }

      const escala = lado / 1100;
      for (let i = 0; i < p.livros.length; i += 4) {
        const c = p.livros[i + 2];
        ctx.globalAlpha = c === 15 ? 1 : 0.6;
        ctx.fillStyle = cor(c);
        ctx.beginPath();
        ctx.arc(p.livros[i] * k, p.livros[i + 1] * k, (0.8 + (p.livros[i + 3] / 10) * 0.7) * escala, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (let j = 0; j < p.eps.length; j += 3) {
        ctx.fillStyle = cor(p.eps[j + 2]);
        ctx.beginPath();
        ctx.arc(p.eps[j] * k, p.eps[j + 1] * k, 1.3 * escala, 0, 6.2832);
        ctx.fill();
      }
      canvas.style.opacity = "1";

      // As capas dos mais citados, por cima dos pontos. Versão pequena de cada
      // uma (~3 KB): aqui elas têm de 16 a 40 px de altura.
      const dpr = lado / canvas.clientWidth;
      const quantas = canvas.clientWidth < 560 ? 45 : 80;
      const capas: { i: number; img: HTMLImageElement }[] = [];
      await Promise.all(
        Array.from({ length: Math.min(quantas, p.capas.length / 2) }, (_, n) => {
          const url = urlDaCapa(p.capas[n * 2 + 1] as string)
            ?.replace(/-[ML]\.jpg$/, "-S.jpg")
            .replace("&zoom=1&", "&zoom=5&");
          if (!url) return null;
          return new Promise<void>((pronto) => {
            const img = new Image();
            img.onload = () => {
              // capa que falta no Open Library volta como gif de 1px
              if (img.naturalWidth > 8) capas.push({ i: p.capas[n * 2] as number, img });
              pronto();
            };
            img.onerror = () => pronto();
            img.src = url;
          });
        })
      );
      if (!vivo) return;
      // do menos pro mais citado: a capa maior fica por cima
      capas.sort((a, b) => p.livros[a.i * 4 + 3] - p.livros[b.i * 4 + 3]);
      for (const { i, img } of capas) {
        const x = p.livros[i * 4] * k;
        const y = p.livros[i * 4 + 1] * k;
        const h = Math.min(40, 15 + (p.livros[i * 4 + 3] / 10) * 2.4) * dpr;
        const w = h * Math.min(0.8, Math.max(0.56, img.naturalWidth / img.naturalHeight));
        const borda = 1.2 * dpr;
        ctx.fillStyle = cor(p.livros[i * 4 + 2]);
        ctx.fillRect(x - w / 2 - borda, y - h / 2 - borda, w + borda * 2, h + borda * 2);
        ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
      }
    }

    const olho = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        olho.disconnect();
        desenha().catch(() => {});
      },
      { rootMargin: "400px" }
    );
    olho.observe(canvas);
    return () => {
      vivo = false;
      olho.disconnect();
    };
  }, [versao]);

  return (
    <canvas
      ref={tela}
      aria-hidden="true"
      className={`teia-deriva aspect-square opacity-0 transition-opacity duration-1000 ${className}`}
    />
  );
}
