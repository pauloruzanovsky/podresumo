"use client";

import { useEffect } from "react";

/**
 * Diz ao navegador que a página está em outra língua. O `<html lang="pt-BR">`
 * vem do layout raiz, que é um só pro site inteiro; nas páginas em inglês
 * (/en/...) isto troca o atributo, pra o leitor de tela pronunciar certo e o
 * Chrome não oferecer "traduzir do português". Ao sair, volta ao que era.
 */
export default function LinguaDaPagina({ lang }: { lang: string }) {
  useEffect(() => {
    const antes = document.documentElement.lang;
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = antes;
    };
  }, [lang]);
  return null;
}
