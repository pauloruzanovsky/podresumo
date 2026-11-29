import type { Metadata } from "next";
import Confirmar from "@/components/Confirmar";
import LinguaDaPagina from "@/components/LinguaDaPagina";

export const metadata: Metadata = {
  title: "Confirm your subscription",
  robots: { index: false },
};

/**
 * O link de confirmação de quem se inscreveu pela teia em inglês (/en/graph).
 * Por estar sob /en, o menu do topo já vem em inglês (components/PorIdioma).
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; estado?: string }>;
}) {
  const { t, estado } = await searchParams;
  return (
    <>
      <LinguaDaPagina lang="en" />
      <Confirmar idioma="en" token={t} estado={estado} />
    </>
  );
}
