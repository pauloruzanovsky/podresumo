import type { Metadata } from "next";
import Confirmar from "@/components/Confirmar";

export const metadata: Metadata = {
  title: "Confirmar inscrição",
  robots: { index: false },
};

/** A versão em inglês é app/en/confirm; o conteúdo das duas é components/Confirmar. */
export default async function ConfirmarPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string; estado?: string }>;
}) {
  const { t, estado } = await searchParams;
  return <Confirmar idioma="pt" token={t} estado={estado} />;
}
