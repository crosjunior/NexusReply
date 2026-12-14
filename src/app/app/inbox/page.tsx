import { requireSession } from "@/lib/supabase/server";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { Inbox, type InboxQueue } from "@/components/inbox/Inbox";
import { isValidAreaFilter } from "@/lib/crm/areas";

export const dynamic = "force-dynamic";

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; queue?: string; conversation?: string }>;
}) {
  const [{ workspaceId }, ctx, params] = await Promise.all([requireSession(), getCrmContext(), searchParams]);
  const initialArea = isValidAreaFilter(params.area) ? params.area : "all";
  const initialQueueId = params.queue || null;
  const initialConversationId = params.conversation || null;

  const db = admin();
  let queues: InboxQueue[] = [];
  const qRes = await db
    .from("queues")
    .select("id, name, area, description")
    .eq("workspace_id", workspaceId)
    .order("name")
    .limit(100);

  if (qRes.error) {
    const fallback = await db
      .from("queues")
      .select("id, name, description")
      .eq("workspace_id", workspaceId)
      .order("name")
      .limit(100);
    queues = ((fallback.data ?? []) as Omit<InboxQueue, "area">[]).map((q) => ({ ...q, area: "relationship" }));
  } else {
    queues = (qRes.data ?? []) as InboxQueue[];
  }

  return (
    <Inbox
      workspaceId={workspaceId}
      initialArea={initialArea}
      initialQueueId={initialQueueId}
      initialConversationId={initialConversationId}
      queues={queues}
      isAdmin={isAdminUser(ctx)}
    />
  );
}
