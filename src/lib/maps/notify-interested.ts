import "server-only";
import { admin } from "@/lib/supabase/admin";
import { notify } from "@/lib/crm/audit";
import { MAP_UNIT_STATUS_LABELS, type MapUnitStatus } from "./types";

/**
 * Notifica o time comercial via `notify()` quando uma unidade com leads interessados
 * muda de status (ex.: disponível -> reservada/locada ou vice-versa).
 * Protegido com try/catch para nunca interromper atualizações ou importações.
 */
export async function notifyInterestedLeadsForUnitChanges(
  workspaceId: string,
  changes: Array<{ code: string; previousStatus: MapUnitStatus; newStatus: MapUnitStatus }>,
  sourceLabel: string,
): Promise<number> {
  if (!workspaceId || changes.length === 0) return 0;

  let notifiedCount = 0;
  try {
    const db = admin();
    for (const ch of changes) {
      if (ch.previousStatus === ch.newStatus) continue;
      const code = ch.code.trim();
      if (!code) continue;

      // Busca contatos interessados pela tag `unidade:<CODE>` ou campo `fields.unit`
      const [byTag, byField] = await Promise.all([
        db
          .from("contacts")
          .select("id, name")
          .eq("workspace_id", workspaceId)
          .contains("tags", [`unidade:${code}`])
          .limit(25),
        db
          .from("contacts")
          .select("id, name")
          .eq("workspace_id", workspaceId)
          .eq("fields->>unit", code)
          .limit(25),
      ]);

      const uniqueLeads = new Map<string, string>();
      for (const row of [...(byTag.data ?? []), ...(byField.data ?? [])]) {
        const id = String(row.id ?? "");
        if (id) uniqueLeads.set(id, String(row.name ?? "Lead"));
      }

      if (uniqueLeads.size === 0) continue;

      const sampleNames = Array.from(uniqueLeads.values()).slice(0, 3).join(", ");
      const extra = uniqueLeads.size > 3 ? ` e +${uniqueLeads.size - 3}` : "";
      const prevLabel = MAP_UNIT_STATUS_LABELS[ch.previousStatus] ?? ch.previousStatus;
      const nextLabel = MAP_UNIT_STATUS_LABELS[ch.newStatus] ?? ch.newStatus;

      await notify(workspaceId, {
        type: "map_unit_status_changed",
        title: `Unidade ${code} mudou para ${nextLabel}`,
        body: `Status alterado de ${prevLabel} para ${nextLabel} (${sourceLabel}). ${uniqueLeads.size} lead(s) interessado(s): ${sampleNames}${extra}.`,
        link: "/app/maps",
        severity: ch.newStatus === "available" ? "info" : "warning",
      });
      notifiedCount++;
    }
  } catch (err) {
    console.warn("[maps/notify-interested] falha isolada ao notificar:", err);
  }

  return notifiedCount;
}
