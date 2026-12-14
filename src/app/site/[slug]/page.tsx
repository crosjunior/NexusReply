import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicInstitutionalLanding } from "@/lib/site-builder/public-landing";
import { PublicInstitutionalLanding } from "@/components/site-builder/PublicInstitutionalLanding";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicInstitutionalLanding(slug);
  if (!data) return { title: "Página institucional não encontrada" };

  return {
    title: data.seo.title,
    description: data.seo.description,
    openGraph: {
      title: data.seo.title,
      description: data.seo.description,
      type: "website",
      ...(data.seo.ogImageUrl ? { images: [{ url: data.seo.ogImageUrl }] } : {}),
    },
  };
}

export default async function PublicSiteLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const payload = await getPublicInstitutionalLanding(slug);
  if (!payload) notFound();

  const orgJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: payload.seo.organizationName || payload.workspaceName,
    ...(payload.seo.organizationUrl ? { url: payload.seo.organizationUrl } : {}),
    ...(payload.seo.organizationLogoUrl ? { logo: payload.seo.organizationLogoUrl } : {}),
    ...(payload.seo.sameAs.length > 0 ? { sameAs: payload.seo.sameAs } : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      <PublicInstitutionalLanding payload={payload} />
    </>
  );
}
