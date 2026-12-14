"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { workspaceSettingsCache } from "@/lib/cache/server-ttl";
import { extractUnitsFromPublishedUrl, extractUnitsFromUploadedFile } from "@/lib/maps/units-extract";
import { notifyInterestedLeadsForUnitChanges } from "@/lib/maps/notify-interested";
import {
  applyUnitsImportAtomic,
  computeUnitsImportPreview,
  normalizeUnitCode,
  type ExistingUnitSnapshot,
  type MapUnitHistoryInsert,
  type UnitsImportRepository,
} from "@/lib/maps/units-import";
import type {
  MapRenderItem,
  MapUnitStatus,
  PolygonPoint,
  UnitImportPreview,
  UnitImportRow,
} from "@/lib/maps/types";

function slugify(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function createRepo(): UnitsImportRepository {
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

export async function upsertMapFloorAction(input: {
  id?: string;
  name: string;
  slug?: string;
  floor_order?: number;
  svg_outline?: string | null;
  hero_video_url?: string | null;
  renders?: MapRenderItem[];
  is_published?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", input.id ? "U" : "C");

    const name = input.name.trim();
    if (!name) return { ok: false, error: "Informe o nome do piso." };
    const slug = slugify(input.slug?.trim() || name) || `piso-${Date.now()}`;
    const db = admin();
    const nowIso = new Date().toISOString();

    const payload = {
      workspace_id: ctx.workspaceId,
      name,
      slug,
      floor_order: Number.isFinite(Number(input.floor_order)) ? Number(input.floor_order) : 0,
      svg_outline: input.svg_outline?.trim() || null,
      hero_video_url: input.hero_video_url?.trim() || null,
      renders: Array.isArray(input.renders) ? input.renders : [],
      is_published: Boolean(input.is_published),
      updated_at: nowIso,
    };

    if (input.id) {
      const { error } = await db
        .from("map_floors")
        .update(payload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId);
      if (error) return { ok: false, error: error.message };

      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "map_floor.updated",
        entity: "map_floors",
        entityId: input.id,
        summary: `Piso "${name}" atualizado`,
      });
      revalidatePath("/app/maps");
      return { ok: true, data: { id: input.id }, message: "Piso atualizado com sucesso." };
    }

    const { data, error } = await db
      .from("map_floors")
      .insert(payload)
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_floor.created",
      entity: "map_floors",
      entityId: String(data.id),
      summary: `Piso "${name}" criado`,
    });
    revalidatePath("/app/maps");
    return { ok: true, data: { id: String(data.id) }, message: "Piso criado com sucesso." };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleFloorPublishedAction(
  floorId: string,
  isPublished: boolean,
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");
    const db = admin();
    const { error } = await db
      .from("map_floors")
      .update({ is_published: isPublished, updated_at: new Date().toISOString() })
      .eq("id", floorId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/maps");
    return { ok: true, message: isPublished ? "Piso publicado no mapa público." : "Piso ocultado do mapa público." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteMapFloorAction(floorId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "D");
    const db = admin();
    const { error } = await db
      .from("map_floors")
      .delete()
      .eq("id", floorId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_floor.deleted",
      entity: "map_floors",
      entityId: floorId,
      summary: "Piso excluído",
    });
    revalidatePath("/app/maps");
    return { ok: true, message: "Piso excluído." };
  } catch (err) {
    return fail(err);
  }
}

export async function upsertMapUnitAction(input: {
  id?: string;
  floor_id: string;
  code: string;
  area_m2?: number | null;
  suggested_segment?: string | null;
  status: MapUnitStatus;
  is_anchor?: boolean;
  polygon?: PolygonPoint[] | null;
  photos?: string[];
  notes?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", input.id ? "U" : "C");

    const code = normalizeUnitCode(input.code);
    if (!code) return { ok: false, error: "Informe o código da unidade." };
    if (!input.floor_id) return { ok: false, error: "Selecione o piso da unidade." };

    const db = admin();
    const nowIso = new Date().toISOString();
    const areaVal =
      input.area_m2 === null || input.area_m2 === undefined || Number.isNaN(Number(input.area_m2))
        ? null
        : Number(input.area_m2);

    const payload = {
      workspace_id: ctx.workspaceId,
      floor_id: input.floor_id,
      code,
      area_m2: areaVal,
      suggested_segment: input.suggested_segment?.trim() || null,
      status: input.status,
      is_anchor: Boolean(input.is_anchor),
      polygon: Array.isArray(input.polygon) && input.polygon.length >= 3 ? input.polygon : null,
      photos: Array.isArray(input.photos) ? input.photos.filter(Boolean) : [],
      notes: input.notes?.trim() || null,
      updated_at: nowIso,
    };

    if (input.id) {
      const { data: prev } = await db
        .from("map_units")
        .select("status, area_m2, code")
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();

      const { error } = await db
        .from("map_units")
        .update(payload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId);
      if (error) return { ok: false, error: error.message };

      const prevStatus = (prev?.status as MapUnitStatus | undefined) ?? input.status;
      const prevArea = prev?.area_m2 !== null && prev?.area_m2 !== undefined ? Number(prev.area_m2) : null;

      if (prevStatus !== input.status || prevArea !== areaVal) {
        await db.from("map_unit_history").insert({
          workspace_id: ctx.workspaceId,
          unit_id: input.id,
          previous_status: prevStatus,
          new_status: input.status,
          previous_area: prevArea,
          new_area: areaVal,
          changed_by: ctx.userId,
          source: "manual",
          notes: payload.notes,
        });
      }

      if (prevStatus !== input.status) {
        await notifyInterestedLeadsForUnitChanges(
          ctx.workspaceId,
          [{ code, previousStatus: prevStatus, newStatus: input.status }],
          "edição manual",
        );
      }

      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "map_unit.updated",
        entity: "map_units",
        entityId: input.id,
        summary: `Unidade ${code} atualizada (${input.status})`,
      });
      revalidatePath("/app/maps");
      return { ok: true, data: { id: input.id }, message: `Unidade ${code} atualizada.` };
    }

    const { data, error } = await db
      .from("map_units")
      .insert(payload)
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message };

    await db.from("map_unit_history").insert({
      workspace_id: ctx.workspaceId,
      unit_id: String(data.id),
      previous_status: null,
      new_status: input.status,
      previous_area: null,
      new_area: areaVal,
      changed_by: ctx.userId,
      source: "manual",
      notes: "Unidade criada manualmente",
    });

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_unit.created",
      entity: "map_units",
      entityId: String(data.id),
      summary: `Unidade ${code} criada`,
    });
    revalidatePath("/app/maps");
    return { ok: true, data: { id: String(data.id) }, message: `Unidade ${code} criada.` };
  } catch (err) {
    return fail(err);
  }
}

export async function quickUpdateUnitStatusAction(
  unitId: string,
  newStatus: MapUnitStatus,
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");
    const db = admin();

    const { data: prev } = await db
      .from("map_units")
      .select("code, status, area_m2, notes")
      .eq("id", unitId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (!prev) return { ok: false, error: "Unidade não encontrada." };
    const prevStatus = (prev.status as MapUnitStatus) ?? "available";
    if (prevStatus === newStatus) return { ok: true, message: "Status mantido." };

    const { error } = await db
      .from("map_units")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", unitId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };

    await db.from("map_unit_history").insert({
      workspace_id: ctx.workspaceId,
      unit_id: unitId,
      previous_status: prevStatus,
      new_status: newStatus,
      previous_area: prev.area_m2 !== null && prev.area_m2 !== undefined ? Number(prev.area_m2) : null,
      new_area: prev.area_m2 !== null && prev.area_m2 !== undefined ? Number(prev.area_m2) : null,
      changed_by: ctx.userId,
      source: "manual",
      notes: "Troca rápida de status no painel",
    });

    await notifyInterestedLeadsForUnitChanges(
      ctx.workspaceId,
      [{ code: String(prev.code), previousStatus: prevStatus, newStatus }],
      "troca rápida no painel",
    );

    revalidatePath("/app/maps");
    return { ok: true, message: `Status da unidade ${prev.code} atualizado.` };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteMapUnitAction(unitId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "D");
    const db = admin();
    const { error } = await db
      .from("map_units")
      .delete()
      .eq("id", unitId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_unit.deleted",
      entity: "map_units",
      entityId: unitId,
      summary: "Unidade excluída",
    });
    revalidatePath("/app/maps");
    return { ok: true, message: "Unidade excluída." };
  } catch (err) {
    return fail(err);
  }
}

export async function previewMapUnitsFileImportAction(
  formData: FormData,
): Promise<ActionResult<{ preview: UnitImportPreview; parsedRows: UnitImportRow[]; sourceFormat: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Selecione um arquivo .xlsx, .csv ou .pdf válido." };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extracted = await extractUnitsFromUploadedFile(file.name, buffer);
    const repo = createRepo();
    const existing = await repo.listUnits(ctx.workspaceId);
    const preview = computeUnitsImportPreview(ctx.workspaceId, existing, extracted.rows, extracted.errors);

    return {
      ok: true,
      data: {
        preview,
        parsedRows: extracted.rows,
        sourceFormat: extracted.sourceFormat,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function previewMapUnitsUrlImportAction(
  url: string,
): Promise<ActionResult<{ preview: UnitImportPreview; parsedRows: UnitImportRow[]; sourceFormat: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    const extracted = await extractUnitsFromPublishedUrl(url);
    const repo = createRepo();
    const existing = await repo.listUnits(ctx.workspaceId);
    const preview = computeUnitsImportPreview(ctx.workspaceId, existing, extracted.rows, extracted.errors);

    return {
      ok: true,
      data: {
        preview,
        parsedRows: extracted.rows,
        sourceFormat: `url:${extracted.sourceFormat}`,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function confirmMapUnitsImportAction(
  rows: UnitImportRow[],
  source: string,
): Promise<ActionResult<{ appliedCount: number; unchangedCount: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    const repo = createRepo();
    const result = await applyUnitsImportAtomic(repo, {
      workspaceId: ctx.workspaceId,
      rows,
      changedBy: ctx.userId,
      source: source || "import",
    });

    if (!result.ok) {
      const firstErr = result.preview.errors[0]?.message ?? "Existem códigos inválidos na importação.";
      return { ok: false, error: `Importação cancelada (tudo ou nada): ${firstErr}` };
    }

    if (result.statusChangedUnits.length > 0) {
      await notifyInterestedLeadsForUnitChanges(ctx.workspaceId, result.statusChangedUnits, source || "importação");
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_units.imported",
      entity: "map_units",
      summary: `Importação (${source}) aplicou ${result.appliedCount} atualização(ões)`,
    });

    revalidatePath("/app/maps");
    return {
      ok: true,
      data: {
        appliedCount: result.appliedCount,
        unchangedCount: result.preview.unchangedCount,
      },
      message: `${result.appliedCount} unidade(s) atualizada(s) com histórico registrado.`,
    };
  } catch (err) {
    return fail(err);
  }
}

export async function rotateMapWebhookSecretAction(): Promise<ActionResult<{ secret: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    const newSecret = `mapsec_${crypto.randomBytes(24).toString("hex")}`;
    const db = admin();
    const { data: wsRow } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const prevSettings =
      wsRow?.settings && typeof wsRow.settings === "object" && !Array.isArray(wsRow.settings)
        ? (wsRow.settings as Record<string, unknown>)
        : {};

    const { error } = await db
      .from("workspaces")
      .update({
        settings: {
          ...prevSettings,
          map_units_webhook_secret: newSecret,
        },
      })
      .eq("id", ctx.workspaceId);

    if (error) return { ok: false, error: error.message };
    workspaceSettingsCache.delete(ctx.workspaceId);

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "map_webhook_secret.rotated",
      entity: "workspaces",
      entityId: ctx.workspaceId,
      summary: "Segredo do webhook de atualização de plantas rotacionado",
    });

    revalidatePath("/app/maps");
    return {
      ok: true,
      data: { secret: newSecret },
      message: "Novo segredo gerado. Copie agora — ele não será exibido novamente em texto puro.",
    };
  } catch (err) {
    return fail(err);
  }
}
