import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { notifyInterestedLeadsForUnitChanges } from "@/lib/maps/notify-interested";
import {
  applyUnitsImportAtomic,
  computeUnitsImportPreview,
  normalizeUnitCode,
  normalizeUnitStatus,
  parseAreaM2,
  parseUnitsFromCsvText,
  type ExistingUnitSnapshot,
  type MapUnitHistoryInsert,
  type UnitsImportRepository,
} from "@/lib/maps/units-import";
import type { MapUnitStatus, UnitImportRow, UnitImportValidationError } from "@/lib/maps/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractRequestSecret(req: NextRequest): string {
  const headerSecret = req.headers.get("x-map-webhook-secret")?.trim();
  if (headerSecret) return headerSecret;
  const auth = req.headers.get("authorization")?.trim() ?? "";
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return "";
}

function createSupabaseUnitsRepo(): UnitsImportRepository {
  const db = admin();
  return {
    async listUnits(workspaceId: string): Promise<ExistingUnitSnapshot[]> {
      const { data, error } = await db
        .from("map_units")
        .select("id, workspace_id, code, status, area_m2, notes")
        .eq("workspace_id", workspaceId)
        .limit(2000);
      if (error) throw new Error(error.message);
      return (data ?? []).map((u) => ({
        id: String(u.id),
        workspace_id: String(u.workspace_id),
        code: String(u.code),
        status: (u.status === "reserved" || u.status === "leased" ? u.status : "available") as MapUnitStatus,
        area_m2: u.area_m2 !== null && u.area_m2 !== undefined ? Number(u.area_m2) : null,
        notes: typeof u.notes === "string" ? u.notes : null,
      }));
    },
    async updateUnit(workspaceId, unitId, patch) {
      const { error } = await db
        .from("map_units")
        .update({
          status: patch.status,
          area_m2: patch.area_m2,
          notes: patch.notes,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", workspaceId)
        .eq("id", unitId);
      if (error) throw new Error(error.message);
    },
    async insertHistory(entries: MapUnitHistoryInsert[]) {
      if (entries.length === 0) return;
      const { error } = await db.from("map_unit_history").insert(entries);
      if (error) throw new Error(error.message);
    },
  };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const wsId = (workspaceId ?? "").trim();
  if (!wsId || !/^[0-9a-f-]{32,40}$/i.test(wsId)) {
    return NextResponse.json({ error: "workspaceId inválido." }, { status: 400 });
  }

  const settings = await loadWorkspaceSettingsCached(wsId);
  if (!isGlobalModuleEnabled(settings, "maps_and_plants")) {
    return NextResponse.json(
      { error: "Módulo Mapa e Plantas desativado para este workspace." },
      { status: 403 },
    );
  }
  const configuredSecret =
    typeof settings.map_units_webhook_secret === "string"
      ? settings.map_units_webhook_secret.trim()
      : "";

  if (!configuredSecret) {
    return NextResponse.json(
      { error: "Webhook de plantas não está configurado para este workspace." },
      { status: 403 },
    );
  }

  const providedSecret = extractRequestSecret(req);
  if (!providedSecret || !timingSafeEquals(providedSecret, configuredSecret)) {
    return NextResponse.json({ error: "Segredo de autenticação inválido." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  let rows: UnitImportRow[] = [];
  let parseErrors: UnitImportValidationError[] = [];

  if (typeof body.csv === "string" && body.csv.trim()) {
    const parsed = parseUnitsFromCsvText(body.csv);
    rows = parsed.rows;
    parseErrors = parsed.errors;
  } else if (Array.isArray(body.units)) {
    body.units.forEach((rawItem, idx) => {
      const rowNumber = idx + 1;
      if (!rawItem || typeof rawItem !== "object") {
        parseErrors.push({ rowNumber, message: `Item ${rowNumber}: objeto inválido.` });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const code = normalizeUnitCode(item.code ?? item.codigo ?? item.unidade);
      if (!code) {
        parseErrors.push({ rowNumber, message: `Item ${rowNumber}: campo "code" obrigatório.` });
        return;
      }
      let status: MapUnitStatus | undefined;
      const rawStatus = item.status ?? item.situacao;
      if (rawStatus !== undefined && rawStatus !== null && String(rawStatus).trim() !== "") {
        const parsedStatus = normalizeUnitStatus(rawStatus);
        if (!parsedStatus) {
          parseErrors.push({
            rowNumber,
            code,
            message: `Item ${rowNumber} (${code}): status inválido "${String(rawStatus)}".`,
          });
          return;
        }
        status = parsedStatus;
      }
      let area_m2: number | undefined;
      const rawArea = item.area_m2 ?? item.area;
      if (rawArea !== undefined && rawArea !== null && String(rawArea).trim() !== "") {
        const parsedArea = parseAreaM2(rawArea);
        if (parsedArea === null) {
          parseErrors.push({
            rowNumber,
            code,
            message: `Item ${rowNumber} (${code}): área inválida "${String(rawArea)}".`,
          });
          return;
        }
        area_m2 = parsedArea;
      }
      const notesRaw = item.notes ?? item.observacoes;
      const notes = typeof notesRaw === "string" ? notesRaw.trim() : undefined;

      rows.push({
        rowNumber,
        code,
        ...(status !== undefined ? { status } : {}),
        ...(area_m2 !== undefined ? { area_m2 } : {}),
        ...(notes !== undefined ? { notes } : {}),
      });
    });
  } else {
    return NextResponse.json(
      { error: 'Envie `{ "units": [...] }` ou `{ "csv": "..." }` no corpo da requisição.' },
      { status: 400 },
    );
  }

  const dryRun = Boolean(body.dryRun);
  const repo = createSupabaseUnitsRepo();

  try {
    if (dryRun) {
      const existing = await repo.listUnits(wsId);
      const preview = computeUnitsImportPreview(wsId, existing, rows, parseErrors);
      return NextResponse.json({ ok: preview.valid, dryRun: true, preview }, { status: preview.valid ? 200 : 422 });
    }

    const result = await applyUnitsImportAtomic(repo, {
      workspaceId: wsId,
      rows,
      parseErrors,
      changedBy: null,
      source: "webhook",
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: "Importação recusada (tudo ou nada): corrija os códigos ou valores inválidos.",
          errors: result.preview.errors,
          preview: result.preview,
        },
        { status: 422 },
      );
    }

    if (result.statusChangedUnits.length > 0) {
      await notifyInterestedLeadsForUnitChanges(wsId, result.statusChangedUnits, "webhook");
    }

    return NextResponse.json(
      {
        ok: true,
        appliedCount: result.appliedCount,
        unchangedCount: result.preview.unchangedCount,
        changes: result.preview.changes,
      },
      { status: 200 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg || "Erro ao processar atualização de unidades." }, { status: 500 });
  }
}
