import { notFound } from "next/navigation";
import type { Metadata } from "next";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import GrupoMendesPageClient from "@/components/portal/GrupoMendesPageClient";
import { loadPortalStoresPayload } from "@/lib/portal/stores";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const payload = await loadPortalStoresPayload(slug);
  const suffix = payload?.brand?.name ? ` · ${payload.brand.name}` : "";
  return {
    title: `Grupo Mendes | 50 anos construindo o futuro do Litoral Paulista${suffix}`,
    description:
      "Grupo Mendes: shopping centers, incorporação, hotelaria, mídia e energia. 50 anos transformando o Litoral Paulista.",
  };
}

export default async function EnterprisePortalGrupoMendesPage({ params }: Props) {
  const { slug } = await params;
  const payload = await loadPortalStoresPayload(slug);
  if (!payload) notFound();

  return (
    <div className="min-h-dvh flex flex-col w-full bg-[#00101B]">
      <EnterprisePortalHeader
        portalSlug={slug}
        brand={payload.brand}
        activePage="grupo-mendes"
      />
      <div className="flex-1">
        <GrupoMendesPageClient
          portalSlug={slug}
          portalName={payload.brand.name}
        />
      </div>
    </div>
  );
}
