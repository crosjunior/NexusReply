/**
 * Distribuição por rodízio (Round-Robin) — P7.
 * Seleciona o próximo executivo ativo da área pulando ausentes (`is_absent = true`).
 * Usa lock distribuído (`acquire_lock`) para evitar colisão em execuções concorrentes.
 */
import { admin } from "../supabase/admin";
import { isMissingP7SchemaError } from "./qualification";

export interface RoundRobinCandidate {
  user_id: string;
  name?: string | null;
  status?: string | null;
  is_absent?: boolean | null;
  access_profile?: string | null;
}

/**
 * Função pura de seleção do próximo membro do rodízio.
 * Filtra membros inativos/suspensos e ausentes (`is_absent === true`), ordena de forma
 * determinística por `user_id` e retorna o próximo após `lastUserId` (circular).
 */
export function pickNextRoundRobinMember(
  members: RoundRobinCandidate[],
  lastUserId: string | null | undefined,
): RoundRobinCandidate | null {
  const eligible = members
    .filter((m) => {
      if (!m.user_id) return false;
      const st = (m.status ?? "active").toLowerCase();
      if (st !== "active") return false;
      if (m.is_absent === true) return false;
      return true;
    })
    .sort((a, b) => a.user_id.localeCompare(b.user_id));

  if (eligible.length === 0) return null;
  if (!lastUserId) return eligible[0];

  const idx = eligible.findIndex((m) => m.user_id === lastUserId);
  if (idx === -1) return eligible[0];
  return eligible[(idx + 1) % eligible.length];
}

export interface AssignRoundRobinInput {
  workspaceId: string;
  area?: string | null;
  conversationId?: string | null;
  dealId?: string | null;
}

export interface AssignRoundRobinResult {
  assignedUserId: string | null;
  assignedName: string | null;
  reason?: "locked" | "no_eligible_member" | "assigned" | "error";
}

/**
 * Atribui o próximo executivo disponível via rodízio para a área no workspace,
 * atualizando `round_robin_state`, `conversations.assigned_to` e `deals.owner_user_id`.
 * Degrada de forma segura se a migration 0030 ainda não tiver sido aplicada.
 */
export async function assignRoundRobin(input: AssignRoundRobinInput): Promise<AssignRoundRobinResult> {
  const area = (input.area || "commercial").trim().toLowerCase();
  const db = admin();
  const lockKey = `round_robin:${input.workspaceId}:${area}`;

  try {
    const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
      lock_key: lockKey,
      ttl_seconds: 15,
    });
    if (lockErr || !locked) {
      return { assignedUserId: null, assignedName: null, reason: "locked" };
    }

    try {
      // 1. Carrega membros do workspace (fallback se coluna is_absent não existir)
      let members: RoundRobinCandidate[] = [];
      const withAbsent = await db
        .from("workspace_members")
        .select("user_id, display_name, email, status, is_absent, access_profile")
        .eq("workspace_id", input.workspaceId);

      if (withAbsent.error && isMissingP7SchemaError(withAbsent.error)) {
        const legacy = await db
          .from("workspace_members")
          .select("user_id, display_name, email, status, access_profile")
          .eq("workspace_id", input.workspaceId);
        members = (legacy.data ?? []).map((m) => ({
          user_id: String(m.user_id),
          name: (m.display_name as string) || (m.email as string) || null,
          status: (m.status as string) ?? "active",
          is_absent: false,
          access_profile: (m.access_profile as string) ?? null,
        }));
      } else {
        members = (withAbsent.data ?? []).map((m) => ({
          user_id: String(m.user_id),
          name: (m.display_name as string) || (m.email as string) || null,
          status: (m.status as string) ?? "active",
          is_absent: Boolean(m.is_absent),
          access_profile: (m.access_profile as string) ?? null,
        }));
      }

      // 2. Lê ponteiro atual em round_robin_state (se tabela existir)
      let lastUserId: string | null = null;
      const stateRes = await db
        .from("round_robin_state")
        .select("last_user_id")
        .eq("workspace_id", input.workspaceId)
        .eq("area", area)
        .maybeSingle();

      if (!stateRes.error && stateRes.data?.last_user_id) {
        lastUserId = String(stateRes.data.last_user_id);
      }

      const next = pickNextRoundRobinMember(members, lastUserId);
      if (!next) {
        return { assignedUserId: null, assignedName: null, reason: "no_eligible_member" };
      }

      // 3. Atualiza ponteiro (ignora silenciosamente se tabela 0030 ausente)
      if (!stateRes.error || !isMissingP7SchemaError(stateRes.error)) {
        await db.from("round_robin_state").upsert(
          {
            workspace_id: input.workspaceId,
            area,
            last_user_id: next.user_id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "workspace_id,area" },
        );
      }

      // 4. Atribui na conversa e no card do funil (escopados ao workspace_id)
      if (input.conversationId) {
        await db
          .from("conversations")
          .update({ assigned_to: next.user_id })
          .eq("id", input.conversationId)
          .eq("workspace_id", input.workspaceId);
      }

      if (input.dealId) {
        await db
          .from("deals")
          .update({ owner_user_id: next.user_id, updated_at: new Date().toISOString() })
          .eq("id", input.dealId)
          .eq("workspace_id", input.workspaceId);
      }

      return {
        assignedUserId: next.user_id,
        assignedName: next.name ?? null,
        reason: "assigned",
      };
    } finally {
      await db.rpc("release_lock", { lock_key: lockKey });
    }
  } catch (err) {
    console.warn("[round-robin] falha ao atribuir membro:", err);
    return { assignedUserId: null, assignedName: null, reason: "error" };
  }
}
