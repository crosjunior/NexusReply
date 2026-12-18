import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { loadPublicWayfindingPayload } from "@/lib/wayfinding/server";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import Map3DWayfindingViewer from "@/components/wayfinding/Map3DWayfindingViewer";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    origem?: string;
    destino?: string;
    q?: string;
    device?: string;
    modo?: string;
    totem?: string;
    totem_id?: string;
  }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const payload = await loadPublicWayfindingPayload(slug);
  if (!payload) return { title: "Mapa Virtual 3D" };
  return {
    title: `Mapa Virtual 3D · ${payload.brand.name}`,
    description: `Encontre lojas, restaurantes, serviços e trace sua rota 3D interativa no ${payload.brand.name}.`,
  };
}

export default async function EnterprisePortalMapaPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;

  const payload = await loadPublicWayfindingPayload(slug);
  if (!payload) notFound();

  const isTotem =
    sp.modo === "totem" ||
    sp.device === "totem" ||
    Boolean(sp.totem_id) ||
    Boolean(sp.totem);

  const device: "mobile" | "totem" | "web" = isTotem
    ? "totem"
    : sp.device === "mobile"
      ? "mobile"
      : "web";

  return (
    <div className="flex flex-col h-dvh w-full overflow-hidden bg-[#f9fafb]">
      {!isTotem && (
        <EnterprisePortalHeader portalSlug={slug} brand={payload.brand} />
      )}
      <div className="flex-1 min-h-0 relative">
        <Map3DWayfindingViewer
          payload={payload}
          initialOriginSlug={sp.origem ?? null}
          initialDestination={sp.destino ?? null}
          initialQuery={sp.q ?? null}
          initialDevice={device}
          initialTotemId={sp.totem_id ?? null}
          initialTotemCode={sp.totem ?? null}
        />
      </div>
    </div>
  );
}
