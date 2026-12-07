import "server-only";
import { admin } from "../supabase/admin";
import { membersListCache } from "../cache/server-ttl";

export interface MemberLite {
  user_id: string;
  email: string;
  name: string;
  access_profile: string;
  status: string;
}

/** Membros da empresa (com cache TTL 60s para seleção de responsável e exibição de autoria). */
export async function loadMembers(workspaceId: string): Promise<MemberLite[]> {
  const cached = membersListCache.get(workspaceId);
  if (cached) return cached;

  const { data } = await admin()
    .from("workspace_members")
    .select("user_id, email, display_name, access_profile, status, role")
    .eq("workspace_id", workspaceId);
  const members: MemberLite[] = (data ?? []).map((m) => ({
    user_id: m.user_id as string,
    email: (m.email as string) ?? "",
    name: (m.display_name as string) || ((m.email as string) ?? "").split("@")[0] || "Usuário",
    access_profile: (m.access_profile as string) ?? (m.role === "agent" ? "atendente" : "administrador"),
    status: (m.status as string) ?? "active",
  }));
  membersListCache.set(workspaceId, members, 60_000);
  return members;
}

export function memberName(members: MemberLite[], userId?: string | null) {
  if (!userId) return "—";
  return members.find((m) => m.user_id === userId)?.name ?? "Usuário";
}
