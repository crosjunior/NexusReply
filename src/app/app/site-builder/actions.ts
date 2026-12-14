"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { extractLandingCollectionFromFile } from "@/lib/site-builder/landing-extract";
import {
  LandingSectionsSchema,
  LandingSeoSchema,
  mergeCollectionIntoSections,
  mergeLandingWithDefaults,
  type CollectionImportPreviewResult,
  type LandingPortfolioItem,
  type LandingPropertyItem,
  type LandingSections,
  type LandingSeo,
  type LandingStat,
  type TargetImportCollection,
} from "@/lib/site-builder/landing";

function normalizeSlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export async function saveInstitutionalLandingAction(input: {
  id?: string;
  slug: string;
  is_published: boolean;
  seo: LandingSeo;
  sections: LandingSections;
}): Promise<ActionResult<{ id: string; slug: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", input.id ? "U" : "C");

    const slug = normalizeSlug(input.slug);
    if (!slug || slug.length < 2) {
      return { ok: false, error: "Informe um slug válido com ao menos 2 caracteres (letras, números e hífen)." };
    }

    const seoParsed = LandingSeoSchema.safeParse(input.seo);
    if (!seoParsed.success) {
      return { ok: false, error: "Configuração de SEO inválida." };
    }
    const sectionsParsed = LandingSectionsSchema.safeParse(input.sections);
    if (!sectionsParsed.success) {
      return { ok: false, error: "Estrutura das seções inválida." };
    }

    const db = admin();
    const nowIso = new Date().toISOString();

    if (input.id) {
      const { error } = await db
        .from("institutional_landings")
        .update({
          slug,
          is_published: Boolean(input.is_published),
          seo: seoParsed.data,
          sections: sectionsParsed.data,
          updated_at: nowIso,
        })
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId);

      if (error) return { ok: false, error: error.message };

      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "institutional_landing.updated",
        entity: "institutional_landings",
        entityId: input.id,
        summary: `Landing institucional /site/${slug} atualizada (publicada: ${input.is_published ? "sim" : "não"})`,
      });
      revalidatePath("/app/site-builder");
      revalidatePath(`/site/${slug}`);
      return { ok: true, data: { id: input.id, slug }, message: "Landing institucional salva com sucesso." };
    }

    const { data, error } = await db
      .from("institutional_landings")
      .insert({
        workspace_id: ctx.workspaceId,
        slug,
        is_published: Boolean(input.is_published),
        seo: seoParsed.data,
        sections: sectionsParsed.data,
        updated_at: nowIso,
      })
      .select("id")
      .single();

    if (error) return { ok: false, error: error.message };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "institutional_landing.created",
      entity: "institutional_landings",
      entityId: String(data.id),
      summary: `Landing institucional /site/${slug} criada`,
    });
    revalidatePath("/app/site-builder");
    revalidatePath(`/site/${slug}`);
    return { ok: true, data: { id: String(data.id), slug }, message: "Landing institucional criada com sucesso." };
  } catch (err) {
    return fail(err);
  }
}

export async function previewLandingCollectionImportAction(
  formData: FormData,
): Promise<ActionResult<CollectionImportPreviewResult>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    const file = formData.get("file");
    const target = String(formData.get("targetCollection") ?? "properties") as TargetImportCollection;
    if (!["properties", "portfolio", "stats"].includes(target)) {
      return { ok: false, error: "Coleção de destino inválida." };
    }
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Selecione um arquivo .xlsx, .csv ou .pdf válido." };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const preview = await extractLandingCollectionFromFile(file.name, buffer, target);
    return { ok: true, data: preview };
  } catch (err) {
    return fail(err);
  }
}

export async function applyLandingCollectionImportAction(input: {
  landingId: string;
  targetCollection: TargetImportCollection;
  items: Array<LandingPropertyItem | LandingPortfolioItem | LandingStat>;
  mode: "append" | "replace";
}): Promise<ActionResult<{ totalItems: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "cms", "U");

    if (!input.landingId) {
      return { ok: false, error: "Salve a landing institucional antes de aplicar a importação." };
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      return { ok: false, error: "Nenhum item para importar." };
    }

    const db = admin();
    const { data: row, error: fetchErr } = await db
      .from("institutional_landings")
      .select("id, slug, seo, sections")
      .eq("id", input.landingId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (fetchErr || !row) {
      return { ok: false, error: "Landing institucional não encontrada neste workspace." };
    }

    const merged = mergeLandingWithDefaults(row.seo, row.sections, ctx.workspaceName);
    const updatedSections = mergeCollectionIntoSections(
      merged.sections,
      input.targetCollection,
      input.items,
      input.mode,
    );

    const { error: updErr } = await db
      .from("institutional_landings")
      .update({
        sections: updatedSections,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.landingId)
      .eq("workspace_id", ctx.workspaceId);

    if (updErr) return { ok: false, error: updErr.message };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "institutional_landing.collection_imported",
      entity: "institutional_landings",
      entityId: input.landingId,
      summary: `Importação (${input.mode}) de ${input.items.length} item(ns) na coleção ${input.targetCollection}`,
    });

    revalidatePath("/app/site-builder");
    if (row.slug) revalidatePath(`/site/${row.slug}`);

    return {
      ok: true,
      data: { totalItems: input.items.length },
      message: `${input.items.length} item(ns) importado(s) para ${input.targetCollection}.`,
    };
  } catch (err) {
    return fail(err);
  }
}
