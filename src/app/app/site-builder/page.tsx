import Link from "next/link";
import { LayoutTemplate, Lock } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { getCrmContext } from "@/lib/crm/context";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { admin } from "@/lib/supabase/admin";
import { normalizeCompanySlug } from "@/lib/company/slug";
import { createDefaultLandingConfig, mergeLandingWithDefaults } from "@/lib/site-builder/landing";
import { SiteBuilderClient } from "@/components/site-builder/SiteBuilderClient";

export const dynamic = "force-dynamic";

export default async function SiteBuilderPage() {
  const ctx = await getCrmContext();
  const moduleEnabled = await isWorkspaceModuleEnabled(ctx.workspaceId, "institutional_landing");
  if (!moduleEnabled) {
    return (
      <div className="mx-auto max-w-3xl p-4 sm:p-8">
        <div className="card p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900">Módulo Landing Institucional desativado</h1>
          <p className="text-sm text-zinc-500">
            Este módulo não está habilitado para a sua empresa no momento. Utilize o módulo <strong>CMS &amp; Landing Pages</strong> ou solicite a ativação ao Administrador Global.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Link href="/app/cms" className="btn-secondary text-xs">
              Ir para CMS &amp; Landing Pages
            </Link>
            {ctx.isSuperAdmin && (
              <Link href="/app/admin/modules" className="btn-primary text-xs">
                Gerenciar módulos no Console Global
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }
  const db = admin();

  const [wsRes, landingRes] = await Promise.all([
    db.from("workspaces").select("slug, name, trade_name").eq("id", ctx.workspaceId).maybeSingle(),
    db
      .from("institutional_landings")
      .select("id, slug, is_published, seo, sections, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const migrationReady = !landingRes.error;
  const wsData = wsRes.data as { slug?: string | null; name?: string | null; trade_name?: string | null } | null;
  const defaultSlug =
    wsData?.slug?.trim() ||
    normalizeCompanySlug(wsData?.trade_name || wsData?.name || ctx.workspaceName) ||
    "institucional";

  const existing = landingRes.data as
    | { id: string; slug: string; is_published: boolean; seo: unknown; sections: unknown }
    | null;

  const initialConfig = existing
    ? mergeLandingWithDefaults(existing.seo, existing.sections, ctx.workspaceName)
    : createDefaultLandingConfig(ctx.workspaceName);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={LayoutTemplate}
        title="Landing Page Institucional"
        description="Edite manualmente seções, SEO, coleções e mapa 3D embutido ou atualize imóveis, portfólio e contadores via upload de PDF ou planilha (XLSX/CSV)."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Landing Institucional" }]}
      />
      <SiteBuilderClient
        landingId={existing?.id}
        initialSlug={existing?.slug ?? defaultSlug}
        initialPublished={Boolean(existing?.is_published)}
        initialSeo={initialConfig.seo}
        initialSections={initialConfig.sections}
        canEdit={ctx.can("cms", "U")}
        migrationReady={migrationReady}
      />
    </div>
  );
}
