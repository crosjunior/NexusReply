import type { Metadata } from "next";
import { getPlatformBrand } from "@/lib/platform/brand";
import { formatProjectSlugLabel, normalizeKickoffProjectSlug } from "@/lib/kickoff/types";
import { KickoffFormClient } from "./KickoffFormClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ projeto?: string; slug?: string }>;
}): Promise<Metadata> {
  const [params, brand] = await Promise.all([searchParams, getPlatformBrand()]);
  const rawProject = params?.projeto ?? params?.slug;
  const projectSlug = normalizeKickoffProjectSlug(rawProject);
  const projectLabel = rawProject ? formatProjectSlugLabel(projectSlug) : null;

  return {
    title: projectLabel
      ? `Formulário de Kickoff e Alinhamento — ${projectLabel}`
      : `Formulário de Kickoff e Alinhamento — ${brand.appName}`,
    description: `Projeto Agentes de IA & Funil Comercial Digital • ${brand.appName}`,
  };
}

export default async function PublicKickoffPage({
  searchParams,
}: {
  searchParams: Promise<{ projeto?: string; slug?: string }>;
}) {
  const [params, brand] = await Promise.all([searchParams, getPlatformBrand()]);
  const rawProject = params?.projeto ?? params?.slug;
  const projectSlug = normalizeKickoffProjectSlug(rawProject);
  const projectLabel = rawProject ? formatProjectSlugLabel(projectSlug) : "";

  return (
    <KickoffFormClient
      projectSlug={projectSlug}
      projectLabel={projectLabel}
      platformName={brand.appName}
      platformLogoUrl={brand.logoUrl}
    />
  );
}
