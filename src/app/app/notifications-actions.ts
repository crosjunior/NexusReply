"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { invalidateNotificationsCache } from "@/lib/cache/server-ttl";

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  severity: string;
  read_at: string | null;
  created_at: string;
  workspace_id?: string | null;
}

export async function listNotifications(): Promise<NotificationItem[]> {
  const { workspaceId, selectedWorkspaceIds, user } = await requireSession();
  const ids = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : [workspaceId];
  const { data } = await admin()
    .from("notifications")
    .select("id, title, body, link, severity, read_at, created_at, workspace_id")
    .in("workspace_id", ids)
    .or(`user_id.is.null,user_id.eq.${user.id}`)
    .order("created_at", { ascending: false })
    .limit(20);
  return (data ?? []) as NotificationItem[];
}

export async function markNotificationsRead(): Promise<void> {
  const { workspaceId, selectedWorkspaceIds, user } = await requireSession();
  const ids = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : [workspaceId];
  await admin()
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .in("workspace_id", ids)
    .or(`user_id.is.null,user_id.eq.${user.id}`)
    .is("read_at", null);
  for (const id of ids) {
    invalidateNotificationsCache(id);
  }
  revalidatePath("/app", "layout");
}
