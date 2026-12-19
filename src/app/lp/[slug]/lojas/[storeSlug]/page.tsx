import { notFound } from "next/navigation";
import type { Metadata } from "next";
import EnterprisePortalHeader from "@/components/portal/EnterprisePortalHeader";
import StoreLandingPageClient from "@/components/portal/StoreLandingPageClient";
import { loadPortalStoreDetail } from "@/lib/portal/stores";
import { getActiveMerchantSession } from "@/lib/portal/merchant-auth";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string; storeSlug: string }>;
  searchParams: Promise<{ preview?: string }>;
}

async function canPreviewStore(storeSlug: string, portalSlug: string): Promise<boolean> {
  const cmsCheck = await requireCmsApiAuth().catch(() => ({ auth: null, error: true }));
  if (cmsCheck.auth && !cmsCheck.error) return true;
  const merchant = await getActiveMerchantSession();
  if (!merchant) return false;
  // Permite preview apenas se o lojista autenticado pertencer a este portal/loja
  const previewDetail = await loadPortalStoreDetail(portalSlug, storeSlug, { allowInactivePreview: true });
  return Boolean(previewDetail && previewDetail.store.id === merchant.storeItemId);
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, storeSlug } = await params;
  const sp = await searchParams;
  const wantsPreview = sp.preview === "1";
  const allowPreview = wantsPreview ? await canPreviewStore(storeSlug, slug) : false;

  const detail = await loadPortalStoreDetail(slug, storeSlug, { allowInactivePreview: allowPreview });
  if (!detail) return { title: "Loja não encontrada" };

  const { store, payload } = detail;
  const ogImg = store.bannerUrl || store.imageUrl || store.logoUrl || undefined;
  return {
    title: `${store.name} · ${payload.brand.name}`,
    description:
      store.description ||
      `Conheça ${store.name} no ${payload.brand.name}. Veja localização, ofertas exclusivas, horários e contatos.`,
    openGraph: ogImg
      ? {
          title: `${store.name} · ${payload.brand.name}`,
          description: store.description || undefined,
          images: [{ url: ogImg }],
        }
      : undefined,
  };
}

export default async function StoreLandingPage({ params, searchParams }: Props) {
  const { slug, storeSlug } = await params;
  const sp = await searchParams;
  const wantsPreview = sp.preview === "1";
  const allowPreview = wantsPreview ? await canPreviewStore(storeSlug, slug) : false;

  const detail = await loadPortalStoreDetail(slug, storeSlug, { allowInactivePreview: allowPreview });
  if (!detail) notFound();

  return (
    <div className="min-h-dvh flex flex-col w-full">
      <EnterprisePortalHeader
        portalSlug={slug}
        brand={detail.payload.brand}
        activePage="lojas"
      />
      <div className="flex-1">
        <StoreLandingPageClient
          payload={detail.payload}
          store={detail.store}
          isPreview={detail.isPreview}
        />
      </div>
    </div>
  );
}
