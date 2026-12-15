import { getCrmContext } from "@/lib/crm/context";
import { loadWorkspaceActiveChannels } from "@/lib/channels/active-channels";
import { listMessageTemplates } from "./actions";
import { TemplatesManager } from "@/components/templates/TemplatesManager";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const ctx = await getCrmContext();
  const [{ templates, migrationPending }, channelsInfo] = await Promise.all([
    listMessageTemplates(),
    loadWorkspaceActiveChannels(ctx.workspaceId),
  ]);
  return (
    <TemplatesManager
      initialTemplates={templates}
      migrationPending={migrationPending}
      activeChannels={channelsInfo.activeChannels}
    />
  );
}
