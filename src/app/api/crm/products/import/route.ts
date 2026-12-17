import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  buildSharedDomainOrFilter,
  loadCompanyGroupIdsForWorkspace,
  loadOwnershipOptionsForUser,
} from "@/lib/company/multi-company";
import { canEditOwnedRecord, resolveRecordOwnership } from "@/lib/company/rules";
import { formatProductDescription, normalizeSearchText } from "@/lib/crm/products";
import {
  parseSpreadsheetProductsBuffer,
  planProductImportBatch,
  type ParsedProductImportRow,
} from "@/lib/crm/products-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB

function buildProductPayloads(row: ParsedProductImportRow, workspaceId: string, groupId: string | null) {
  const formattedDescription = formatProductDescription(row.description, {
    availability_status: row.availability_status,
    offer_type: row.offer_type,
    subcategory: row.subcategory || null,
    location: row.location || null,
    tags: row.tags,
    attributes: row.attributes,
  });

  const basePayload = {
    workspace_id: workspaceId,
    name: row.name,
    sku: row.sku || null,
    kind: row.kind,
    category: row.category || null,
    price: row.price,
    recurrence: row.recurrence,
    sla_hours: row.sla_hours,
    description: formattedDescription || null,
    documentation_url: row.documentation_url || null,
    status: row.status,
    updated_at: new Date().toISOString(),
  };

  const extendedNoImage = {
    ...basePayload,
    visibility_scope: row.visibility_scope,
    shared_workspace_ids: [] as string[],
    owner_group_id: row.visibility_scope === "workspace_group" ? groupId : null,
    availability_status: row.availability_status,
    offer_type: row.offer_type,
    subcategory: row.subcategory || null,
    location: row.location || null,
    tags: row.tags,
    attributes: row.attributes,
    search_text: normalizeSearchText(
      row.name,
      row.sku,
      row.category,
      row.subcategory,
      row.location,
      ...row.tags,
      ...Object.entries(row.attributes).flat(),
      row.description,
    ),
  };

  const extendedWithImage = {
    ...extendedNoImage,
    image_url: row.image_url || null,
  };

  return { basePayload, extendedNoImage, extendedWithImage };
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", "R");

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "Envio multipart inválido." }, { status: 400 });
    }

    const file = form.get("file");
    const mode = String(form.get("mode") ?? "preview").toLowerCase() === "apply" ? "apply" : "preview";
    const requestedWorkspaceId = String(form.get("target_workspace_id") ?? "").trim() || undefined;

    if (!(file instanceof File) || file.size <= 0) {
      return NextResponse.json({ error: "Selecione uma planilha Excel (.xlsx/.xls) ou CSV (.csv)." }, { status: 400 });
    }
    if (file.size > MAX_IMPORT_BYTES) {
      return NextResponse.json({ error: "A planilha excede o limite de 15 MB." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parseSpreadsheetProductsBuffer(file.name, buffer);
    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const db = admin();
    const [ownershipOptions, groupIds] = await Promise.all([
      loadOwnershipOptionsForUser(ctx),
      loadCompanyGroupIdsForWorkspace(ctx.workspaceId),
    ]);
    const writableIds = ownershipOptions.writableCompanies.map((c) => c.workspaceId);
    const canEditActive = ctx.can("products", "U");

    const { data: existingRows, error: fetchErr } = await db
      .from("products")
      .select(
        "id, workspace_id, name, sku, kind, availability_status, offer_type, subcategory, location, tags, attributes, recurrence, description",
      )
      .or(buildSharedDomainOrFilter(ctx.workspaceId, groupIds))
      .limit(5000);

    if (fetchErr) {
      return NextResponse.json({ error: `Falha ao consultar catálogo atual: ${fetchErr.message}` }, { status: 500 });
    }

    const plan = planProductImportBatch(
      parsed.rows,
      (existingRows ?? []).map((r) => ({
        id: String(r.id),
        workspace_id: String(r.workspace_id),
        name: String(r.name ?? ""),
        sku: (r.sku as string | null) ?? null,
        description: (r.description as string | null) ?? null,
        availability_status: (r.availability_status as string | null) ?? null,
        offer_type: (r.offer_type as string | null) ?? null,
        subcategory: (r.subcategory as string | null) ?? null,
        location: (r.location as string | null) ?? null,
        tags: (r.tags as string[] | null) ?? null,
        attributes: (r.attributes as Record<string, unknown> | null) ?? null,
        recurrence: (r.recurrence as string | null) ?? null,
        kind: (r.kind as string | null) ?? null,
        can_edit: canEditOwnedRecord({
          recordWorkspaceId: String(r.workspace_id),
          writableCompanyIds: writableIds,
          canEditActive,
        }),
      })),
    );

    if (mode === "preview") {
      return NextResponse.json({
        ok: true,
        mode: "preview",
        summary: plan.summary,
        items: plan.items.map((item) => ({
          rowNumber: item.rowNumber,
          operation: item.operation,
          rawOperation: item.rawOperation,
          status: item.status,
          name: item.name,
          description: item.description,
          sku: item.sku,
          existingId: item.existingId,
          reason: item.reason,
        })),
      });
    }

    // Modo apply: valida permissões de escrita conforme operações válidas
    if (plan.summary.toCreate > 0) assertCan(ctx, "products", "C");
    if (plan.summary.toUpdate > 0) assertCan(ctx, "products", "U");
    if (plan.summary.toDelete > 0) assertCan(ctx, "products", "D");

    const resolvedOwnership = resolveRecordOwnership({
      requestedWorkspaceId,
      requestedScope: "company",
      requestedSharedIds: [],
      requestedGroupId: null,
      activeWorkspaceId: ctx.workspaceId,
      writableCompanyIds: writableIds,
      managedGroups: ownershipOptions.managedGroups,
      allowSharing: true,
    });
    const defaultGroupId = groupIds[0] ?? null;

    let created = 0;
    let updated = 0;
    let deleted = 0;
    let inactivated = 0;
    const runtimeErrors: Array<{ rowNumber: number; name: string; reason: string }> = [];

    for (const item of plan.items) {
      if (item.status === "create") {
        const { basePayload, extendedNoImage, extendedWithImage } = buildProductPayloads(
          item.row,
          resolvedOwnership.workspaceId,
          item.row.visibility_scope === "workspace_group" ? defaultGroupId : null,
        );
        let { error } = await db.from("products").insert(extendedWithImage);
        if (error && /image_url|schema cache/i.test(error.message ?? "")) {
          ({ error } = await db.from("products").insert(extendedNoImage));
        }
        if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
          ({ error } = await db.from("products").insert(basePayload));
        }
        if (error) {
          runtimeErrors.push({ rowNumber: item.rowNumber, name: item.name, reason: error.message });
        } else {
          created++;
        }
      } else if (item.status === "update" && item.existingId && item.existingWorkspaceId) {
        const { basePayload, extendedNoImage, extendedWithImage } = buildProductPayloads(
          item.row,
          item.existingWorkspaceId,
          item.row.visibility_scope === "workspace_group" ? defaultGroupId : null,
        );
        let { error } = await db
          .from("products")
          .update(extendedWithImage)
          .eq("id", item.existingId)
          .eq("workspace_id", item.existingWorkspaceId);
        if (error && /image_url|schema cache/i.test(error.message ?? "")) {
          ({ error } = await db
            .from("products")
            .update(extendedNoImage)
            .eq("id", item.existingId)
            .eq("workspace_id", item.existingWorkspaceId));
        }
        if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
          ({ error } = await db
            .from("products")
            .update(basePayload)
            .eq("id", item.existingId)
            .eq("workspace_id", item.existingWorkspaceId));
        }
        if (error) {
          runtimeErrors.push({ rowNumber: item.rowNumber, name: item.name, reason: error.message });
        } else {
          updated++;
        }
      } else if (item.status === "delete" && item.existingId && item.existingWorkspaceId) {
        const { count } = await db
          .from("tickets")
          .select("id", { count: "exact", head: true })
          .eq("product_id", item.existingId);
        if ((count ?? 0) > 0) {
          const { error } = await db
            .from("products")
            .update({ status: "inactive", updated_at: new Date().toISOString() })
            .eq("id", item.existingId)
            .eq("workspace_id", item.existingWorkspaceId);
          if (error) {
            runtimeErrors.push({ rowNumber: item.rowNumber, name: item.name, reason: error.message });
          } else {
            inactivated++;
          }
        } else {
          const { error } = await db
            .from("products")
            .delete()
            .eq("id", item.existingId)
            .eq("workspace_id", item.existingWorkspaceId);
          if (error) {
            runtimeErrors.push({ rowNumber: item.rowNumber, name: item.name, reason: error.message });
          } else {
            deleted++;
          }
        }
      }
    }

    await logAudit(resolvedOwnership.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "import",
      entity: "product",
      summary: `Importação de catálogo (${file.name}): ${created} incluído(s), ${updated} atualizado(s), ${deleted} excluído(s), ${inactivated} inativado(s), ${plan.summary.duplicates} duplicado(s) bloqueado(s).`,
    });

    revalidatePath("/app/crm/products");

    return NextResponse.json({
      ok: true,
      mode: "apply",
      summary: plan.summary,
      applied: {
        created,
        updated,
        deleted,
        inactivated,
        duplicatesBlocked: plan.summary.duplicates,
        errors: plan.summary.errors + runtimeErrors.length,
      },
      runtimeErrors,
      items: plan.items.map((item) => ({
        rowNumber: item.rowNumber,
        operation: item.operation,
        rawOperation: item.rawOperation,
        status: item.status,
        name: item.name,
        description: item.description,
        sku: item.sku,
        existingId: item.existingId,
        reason: item.reason,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Não foi possível processar a importação.";
    const status = /permissão|não autenticado|acesso/i.test(message) ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
