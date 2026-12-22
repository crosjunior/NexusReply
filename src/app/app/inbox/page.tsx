import { requireSession } from "@/lib/supabase/server";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { Inbox, type InboxConv, type InboxMsg, type InboxQueue, type InboxTemplate } from "@/components/inbox/Inbox";
import { isValidAreaFilter } from "@/lib/crm/areas";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { isAnyWorkspaceModuleEnabled } from "@/lib/workspace/features";

export const dynamic = "force-dynamic";

const INBOX_CONV_SELECT =
  "id, workspace_id, status, bot_paused_until, channel, area, queue_id, conv_tags, last_message_at, last_message_preview, unread_count, contacts(id, username, name, phone_number, email, company, channel, profile_pic, tags, last_interaction_at, opted_out_at)";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; queue?: string; conversation?: string }>;
}) {
  const [{ workspaceId }, ctx, params] = await Promise.all([requireSession(), getCrmContext(), searchParams]);
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [workspaceId];
  const relationshipEnabled =
    ctx.viewMode === "workspace"
      ? await isAnyWorkspaceModuleEnabled(scopeIds, "relationship")
      : isGlobalModuleEnabled(ctx.settings, "relationship");
  const rawArea = isValidAreaFilter(params.area) ? params.area : "all";
  const initialArea =
    !relationshipEnabled && (rawArea === "relationship" || rawArea === "public") ? "commercial" : rawArea;
  const initialQueueId = relationshipEnabled ? params.queue || null : null;
  const initialConversationId = params.conversation || null;

  const db = admin();

  let convQuery = db
    .from("conversations")
    .select(INBOX_CONV_SELECT)
    .in("workspace_id", scopeIds)
    .order("last_message_at", { ascending: false })
    .limit(150);
  if (initialQueueId) {
    convQuery = convQuery.eq("queue_id", initialQueueId);
  }

  // Hidratação SSR em 1 única onda paralela (elimina a cascata cliente de +2s no carregamento inicial)
  const [qRes, convRes, tplRes, initMsgsRes] = await Promise.all([
    db.from("queues").select("id, name, area, description").in("workspace_id", scopeIds).order("name").limit(200),
    convQuery,
    db
      .from("message_templates")
      .select("id, name, channel, content")
      .in("workspace_id", scopeIds)
      .order("name", { ascending: true })
      .limit(200),
    initialConversationId
      ? db
          .from("messages")
          .select("id, conversation_id, direction, source, kind, text, payload, created_at")
          .in("workspace_id", scopeIds)
          .eq("conversation_id", initialConversationId)
          .order("created_at", { ascending: true })
          .limit(300)
      : Promise.resolve({ data: null, error: null }),
  ]);

  let queues: InboxQueue[] = [];
  if (qRes.error) {
    const fallback = await db
      .from("queues")
      .select("id, name, description")
      .in("workspace_id", scopeIds)
      .order("name")
      .limit(200);
    queues = ((fallback.data ?? []) as Omit<InboxQueue, "area">[]).map((q) => ({ ...q, area: "relationship" }));
  } else {
    queues = (qRes.data ?? []) as InboxQueue[];
  }

  let initialConversations = (convRes.data as unknown as InboxConv[]) ?? [];
  if (initialConversationId && !initialConversations.some((c) => c.id === initialConversationId)) {
    const { data: targeted } = await db
      .from("conversations")
      .select(INBOX_CONV_SELECT)
      .in("workspace_id", scopeIds)
      .eq("id", initialConversationId)
      .maybeSingle();
    if (targeted) {
      initialConversations = [targeted as unknown as InboxConv, ...initialConversations];
    }
  }

  const initialTemplates = (tplRes.data as InboxTemplate[] | null) ?? [];
  const initialMessages = (initMsgsRes.data as InboxMsg[] | null) ?? [];

  return (
    <Inbox
      workspaceId={workspaceId}
      workspaceIds={scopeIds}
      viewMode={ctx.viewMode}
      companyNameById={ctx.companyNameById}
      initialArea={initialArea}
      initialQueueId={initialQueueId}
      initialConversationId={initialConversationId}
      queues={relationshipEnabled ? queues : []}
      initialConversations={convRes.error ? undefined : initialConversations}
      initialTemplates={tplRes.error ? undefined : initialTemplates}
      initialMessages={initMsgsRes.error ? undefined : initialMessages}
      isAdmin={isAdminUser(ctx)}
      relationshipEnabled={relationshipEnabled}
    />
  );
}
