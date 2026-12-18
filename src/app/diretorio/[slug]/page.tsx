import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicWayfindingPayload } from "@/lib/wayfinding/server";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import Map3DWayfindingViewer from "@/components/wayfinding/Map3DWayfindingViewer";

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
    title: `Mapa Virtual 3D — ${payload.brand.name}`,
    description: `Encontre lojas, categorias, produtos e trace a menor rota 3D dentro do ${payload.brand.name}.`,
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

  const isTotem =
    pick("modo") === "totem" ||
    pick("device") === "totem" ||
    Boolean(pick("totem_id")) ||
    Boolean(pick("totem"));
  const isEmbedded = pick("embed") === "1";

  const deviceType: "totem" | "mobile" | "web" = isTotem
    ? "totem"
    : pick("device") === "mobile"
      ? "mobile"
      : "web";

  return (
    <div className="flex flex-col h-dvh w-full overflow-hidden bg-[#f9fafb]">
      {!isTotem && !isEmbedded && (
        <EnterprisePortalHeader portalSlug={slug} brand={payload.brand} />
      )}
      <div className="flex-1 min-h-0 relative">
        <Map3DWayfindingViewer
          payload={payload}
          initialOriginSlug={pick("origem")}
          initialTotemId={pick("totem_id")}
          initialTotemCode={pick("totem")}
          initialDestination={pick("destino")}
          initialQuery={pick("q")}
          initialDevice={deviceType}
        />
      </div>
    </div>
  );
}
