import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { resolveTenantBySlug } from "@/lib/company/tenant";
import { LoginClient } from "@/components/auth/LoginClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await resolveTenantBySlug(slug);
  if (!tenant) return { title: "Página não encontrada" };
  return {
    title: `${tenant.portalTitle || tenant.companyName} · Login`,
  };
}

export default async function TenantSlugLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await resolveTenantBySlug(slug);
  if (!tenant) notFound();

  return <LoginClient brandTheme={tenant} />;
}
