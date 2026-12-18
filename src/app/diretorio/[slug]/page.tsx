import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicWayfindingPayload } from "@/lib/wayfinding/server";
import { PublicWayfindingDirectory } from "@/components/wayfinding/PublicWayfindingDirectory";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const payload = await loadPublicWayfindingPayload(slug);
  if (!payload) return { title: "Diretório de Lojas não encontrado" };
  return {
    title: `Lojas e Mapa Interativo — ${payload.brand.name}`,
    description: `Encontre lojas, categorias, produtos e trace a menor rota dentro do ${payload.brand.name}.`,
  };
}

export default async function PublicDirectoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const payload = await loadPublicWayfindingPayload(slug);
  if (!payload) notFound();

  const pick = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] ?? null : v ?? null;
  };

  const deviceParam = pick("device");
  const deviceType: "totem" | "mobile" =
    deviceParam === "totem" || Boolean(pick("totem")) ? "totem" : "mobile";

  return (
    <PublicWayfindingDirectory
      payload={payload}
      initialOriginSlug={pick("origem")}
      initialTotemCode={pick("totem")}
      initialDestinationStoreId={pick("destino")}
      initialSearch={pick("q")}
      embedded={pick("embed") === "1"}
      deviceType={deviceType}
    />
  );
}
