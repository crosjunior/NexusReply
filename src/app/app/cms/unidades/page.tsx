import { Globe } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { CmsOverviewClient } from "@/components/cms/CmsOverviewClient";
import { admin } from "@/lib/supabase/admin";
import { canAccessEmpreendimento, getCmsSessionContext } from "@/lib/cms/permissions";
import type { EmpreendimentoRow } from "@/lib/cms/types";

export const dynamic = "force-dynamic";

export default async function CmsOverviewPage() {
  const ctx = await getCmsSessionContext();
  const db = admin();

  const { data: rawUnits, error } = await db
    .from("empreendimentos")
    .select("*")
    .eq("workspace_id", ctx.workspaceId)
    .order("ordem", { ascending: true })
    .order("nome", { ascending: true });

  const migrationReady = !error;
  const visibleUnits = ((rawUnits ?? []) as EmpreendimentoRow[]).filter((u) =>
    canAccessEmpreendimento(ctx, u.id),
  );

  const sinceDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

  const enrichedUnits = await Promise.all(
    visibleUnits.map(async (u) => {
      const [dirRes, evtRes, banRes, clicksRes] = await Promise.all([
        db.from("diretorio_itens").select("id", { count: "exact", head: true }).eq("empreendimento_id", u.id).eq("ativo", true),
        db.from("agenda_eventos").select("id", { count: "exact", head: true }).eq("empreendimento_id", u.id).eq("ativo", true),
        db.from("lp_banners_carrossel").select("id", { count: "exact", head: true }).eq("empreendimento_id", u.id).eq("ativo", true),
        db.from("links_metricas_diarias").select("cliques").eq("empreendimento_id", u.id).gte("dia", sinceDate),
      ]);

      const cliques30d = (clicksRes.data ?? []).reduce((acc, r) => acc + Number(r.cliques ?? 0), 0);

      return {
        ...u,
        diretorioCount: dirRes.count ?? 0,
        eventosCount: evtRes.count ?? 0,
        bannersCount: banRes.count ?? 0,
        cliques30d,
      };
    }),
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Globe}
        title="CMS Unificado & Landing Pages"
        description="Gerencie empreendimentos, banners, horários, diretório, eventos, webhooks e agentes IA em uma única fonte de verdade."
        breadcrumb={[{ label: "IA e Automação" }, { label: "CMS & Landing Pages" }]}
      />
      <CmsOverviewClient
        units={enrichedUnits}
        isAdminGeral={ctx.cmsPapel === "admin_geral"}
        migrationReady={migrationReady}
      />
    </div>
  );
}
