import { notFound } from "next/navigation";
import type { Metadata } from "next";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import StoreDirectoryClient from "@/components/portal/StoreDirectoryClient";
import { loadPortalStoresPayload } from "@/lib/portal/stores";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    q?: string;
    categoria?: string;
    piso?: string;
  }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const payload = await loadPortalStoresPayload(slug);
  if (!payload) return { title: "Diretório de Lojas" };
  return {
    title: `Lojas · ${payload.brand.name}`,
    description: payload.lead,
  };
}

export default async function EnterprisePortalLojasPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;

  const payload = await loadPortalStoresPayload(slug);
  if (!payload) notFound();

  return (
    <div className="min-h-dvh flex flex-col w-full">
      <EnterprisePortalHeader
        portalSlug={slug}
        brand={payload.brand}
        activePage="lojas"
      />
      <div className="flex-1">
        <StoreDirectoryClient
          payload={payload}
          initialQuery={sp.q ?? ""}
          initialCategory={sp.categoria ?? "Todas"}
          initialFloor={sp.piso ?? "Todos"}
        />
      </div>
    </div>
  );
}
