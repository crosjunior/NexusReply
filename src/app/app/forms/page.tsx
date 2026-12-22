import { requireSession } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { listWorkspaceFormsWithMetrics } from "@/lib/forms/server";
import { FormsManagerClient } from "@/components/forms/FormsManagerClient";
import { Toasts } from "@/components/cms-v2/ui";

export const dynamic = "force-dynamic";

export default async function FormsPage() {
  const [{ workspaceId, activeSlug }, ctx] = await Promise.all([
    requireSession(),
    getCrmContext(),
  ]);

  const { forms, triggers } = await listWorkspaceFormsWithMetrics(workspaceId);

  return (
    <>
      <FormsManagerClient
        initialForms={forms}
        triggers={triggers}
        workspaceId={workspaceId}
        activeSlug={activeSlug}
        canWrite={!ctx.isReadOnlyGroupViewer && (ctx.can("agents", "C") || ctx.can("agents", "U"))}
        canDelete={!ctx.isReadOnlyGroupViewer && ctx.can("agents", "D")}
      />
      <Toasts />
    </>
  );
}
