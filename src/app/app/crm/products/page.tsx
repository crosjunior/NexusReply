import { Package } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import {
  buildSharedDomainOrFilter,
  loadCompanyGroupIdsForWorkspace,
  loadOwnershipOptionsForUser,
} from "@/lib/company/multi-company";
import { canEditOwnedRecord, formatOwnershipBadge, type DomainVisibilityScope } from "@/lib/company/rules";
import { admin } from "@/lib/supabase/admin";
import { parseProductDetails } from "@/lib/crm/products";
import { PageHeader } from "@/components/ui/page";
import { ProductsManager, type ProductRow } from "@/components/crm/ProductsManager";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as {
  __nxProductsHas0011?: boolean;
  __nxProductsHas0022?: boolean;
  __nxProductsHas0055?: boolean;
};

export default async function ProductsPage() {
  const ctx = await getCrmContext();
  const db = admin();

  const [ownershipOptions, groupIds] = await Promise.all([
    loadOwnershipOptionsForUser(ctx),
    loadCompanyGroupIdsForWorkspace(ctx.workspaceId),
  ]);
  const writableIds = ownershipOptions.writableCompanies.map((c) => c.workspaceId);
  const canEditActive = ctx.can("products", "U");

  const domainCols = "workspace_id, visibility_scope, shared_workspace_ids, owner_group_id";
  const extendedCols =
    "id, workspace_id, name, sku, kind, category, subcategory, location, availability_status, offer_type, tags, attributes, price, currency, recurrence, sla_hours, description, documentation_url, status";
  const extendedColsWithImage = `${extendedCols}, image_url`;
  const hierarchyCols = `${extendedColsWithImage}, parent_product_id, product_type, unit_code, area_m2, floor_label, segment, total_units_count, map_unit_id`;
  const baseCols =
    "id, workspace_id, name, sku, kind, category, price, currency, recurrence, sla_hours, description, documentation_url, status";

  let rowsRaw: Record<string, unknown>[] = [];
  if (g.__nxProductsHas0022 !== false) {
    const useImage = g.__nxProductsHas0055 !== false;
    const cols = useImage ? `${domainCols}, ${hierarchyCols}` : `${domainCols}, ${extendedCols}`;
    const firstRes = await db
      .from("products")
      .select(cols)
      .or(buildSharedDomainOrFilter(ctx.workspaceId, groupIds))
      .order("sku", { ascending: true, nullsFirst: false })
      .order("name")
      .limit(1000);
    let finalData: unknown = firstRes.data;
    let finalError = firstRes.error;
    if (finalError && /parent_product_id|product_type|unit_code|area_m2|floor_label|segment|total_units_count|map_unit_id|schema cache/i.test(finalError.message ?? "")) {
      const noHierRes = await db
        .from("products")
        .select(useImage ? `${domainCols}, ${extendedColsWithImage}` : `${domainCols}, ${extendedCols}`)
        .or(buildSharedDomainOrFilter(ctx.workspaceId, groupIds))
        .order("sku", { ascending: true, nullsFirst: false })
        .order("name")
        .limit(1000);
      finalData = noHierRes.data;
      finalError = noHierRes.error;
    }
    if (finalError && /image_url|schema cache/i.test(finalError.message ?? "")) {
      g.__nxProductsHas0055 = false;
      const fallbackRes = await db
        .from("products")
        .select(`${domainCols}, ${extendedCols}`)
        .or(buildSharedDomainOrFilter(ctx.workspaceId, groupIds))
        .order("sku", { ascending: true, nullsFirst: false })
        .order("name")
        .limit(1000);
      finalData = fallbackRes.data;
      finalError = fallbackRes.error;
    }
    if (!finalError) {
      g.__nxProductsHas0022 = true;
      g.__nxProductsHas0011 = true;
      if (useImage && !firstRes.error) g.__nxProductsHas0055 = true;
      rowsRaw = (finalData ?? []) as unknown as Record<string, unknown>[];
    } else if (/column .* does not exist|schema cache/i.test(finalError.message ?? "")) {
      g.__nxProductsHas0022 = false;
    }
  }

  if (g.__nxProductsHas0022 === false && g.__nxProductsHas0011 !== false) {
    const res = await db
      .from("products")
      .select(extendedCols)
      .eq("workspace_id", ctx.workspaceId)
      .order("sku", { ascending: true, nullsFirst: false })
      .order("name")
      .limit(1000);
    if (!res.error) {
      g.__nxProductsHas0011 = true;
      rowsRaw = (res.data ?? []) as unknown as Record<string, unknown>[];
    } else if (/column .* does not exist|schema cache/i.test(res.error.message ?? "")) {
      g.__nxProductsHas0011 = false;
    }
  }

  if (g.__nxProductsHas0022 === false && g.__nxProductsHas0011 === false) {
    const res = await db
      .from("products")
      .select(baseCols)
      .eq("workspace_id", ctx.workspaceId)
      .order("sku", { ascending: true, nullsFirst: false })
      .order("name")
      .limit(1000);
    rowsRaw = (res.data ?? []) as unknown as Record<string, unknown>[];
  }

  const rows: ProductRow[] = rowsRaw.map((r) => {
    const parsed = parseProductDetails({
      availability_status: r.availability_status as string | null | undefined,
      offer_type: r.offer_type as string | null | undefined,
      subcategory: r.subcategory as string | null | undefined,
      location: r.location as string | null | undefined,
      tags: r.tags as string[] | null | undefined,
      attributes: r.attributes as Record<string, unknown> | null | undefined,
      description: r.description as string | null | undefined,
      recurrence: r.recurrence as string | null | undefined,
      kind: r.kind as string | null | undefined,
    });
    const wsId = (r.workspace_id as string) || ctx.workspaceId;
    const scope = ((r.visibility_scope as string) || "company") as DomainVisibilityScope;
    const sharedIds = (r.shared_workspace_ids as string[] | null) ?? [];
    const ownerGroupId = (r.owner_group_id as string | null) ?? null;

    return {
      id: String(r.id),
      workspace_id: wsId,
      visibility_scope: scope,
      shared_workspace_ids: sharedIds,
      owner_group_id: ownerGroupId,
      owner_badge: formatOwnershipBadge({
        recordWorkspaceId: wsId,
        activeWorkspaceId: ctx.workspaceId,
        visibilityScope: scope,
        sharedWorkspaceIds: sharedIds,
        ownerCompanyName: ownershipOptions.companyNamesById[wsId],
        ownerGroupName: ownerGroupId ? ownershipOptions.groupNamesById[ownerGroupId] : null,
      }),
      can_edit_record: canEditOwnedRecord({
        recordWorkspaceId: wsId,
        writableCompanyIds: writableIds,
        canEditActive,
      }),
      name: String(r.name ?? ""),
      sku: (r.sku as string | null) ?? null,
      kind: r.kind === "service" ? "service" : "product",
      category: (r.category as string | null) ?? null,
      subcategory: parsed.subcategory,
      location: parsed.location,
      availability_status: parsed.availability_status,
      offer_type: parsed.offer_type,
      tags: parsed.tags,
      attributes: parsed.attributes,
      summary: parsed.summary,
      price: Number(r.price) || 0,
      currency: String(r.currency ?? "BRL"),
      recurrence: String(r.recurrence ?? "one_time"),
      sla_hours: (r.sla_hours as number | null) ?? null,
      description: (r.description as string | null) ?? null,
      documentation_url: (r.documentation_url as string | null) ?? null,
      image_url: (r.image_url as string | null) ?? null,
      status: r.status === "inactive" ? "inactive" : "active",
      parent_product_id: (r.parent_product_id as string | null) ?? null,
      product_type: (r.product_type as ProductRow["product_type"]) ?? (r.kind === "service" ? "service" : "product"),
      unit_code: (r.unit_code as string | null) ?? null,
      area_m2: r.area_m2 !== null && r.area_m2 !== undefined ? Number(r.area_m2) : null,
      floor_label: (r.floor_label as string | null) ?? null,
      segment: (r.segment as string | null) ?? null,
      total_units_count: r.total_units_count !== null && r.total_units_count !== undefined ? Number(r.total_units_count) : null,
      map_unit_id: (r.map_unit_id as string | null) ?? null,
    };
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Package}
        title="Produtos e serviços"
        description="Catálogo genérico com domínio por empresa ou Workspace, disponibilidade, modalidade, atributos flexíveis e SLA."
        breadcrumb={[{ label: "CRM" }, { label: "Produtos e serviços" }]}
      />
      <ProductsManager
        initial={rows}
        canEdit={canEditActive}
        canCreate={ctx.can("products", "C")}
        canDelete={ctx.can("products", "D")}
        ownershipOptions={ownershipOptions}
      />
    </div>
  );
}
