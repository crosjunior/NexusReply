import { Package } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { parseProductDetails } from "@/lib/crm/products";
import { PageHeader } from "@/components/ui/page";
import { ProductsManager, type ProductRow } from "@/components/crm/ProductsManager";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __nxProductsHas0011?: boolean };

export default async function ProductsPage() {
  const ctx = await getCrmContext();
  const db = admin();

  const extendedCols =
    "id, name, sku, kind, category, subcategory, location, availability_status, offer_type, tags, attributes, price, currency, recurrence, sla_hours, description, documentation_url, status";
  const baseCols = "id, name, sku, kind, category, price, currency, recurrence, sla_hours, description, documentation_url, status";

  let rowsRaw: Record<string, unknown>[] = [];
  if (g.__nxProductsHas0011 !== false) {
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

  if (g.__nxProductsHas0011 === false) {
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
    return {
      id: String(r.id),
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
      status: r.status === "inactive" ? "inactive" : "active",
    };
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Package}
        title="Produtos e serviços"
        description="Catálogo genérico com disponibilidade, modalidade, localização, atributos flexíveis e SLA — usado em negócios, chamados e pelo Agente de IA."
        breadcrumb={[{ label: "CRM" }, { label: "Produtos e serviços" }]}
      />
      <ProductsManager initial={rows} canEdit={ctx.can("products", "U")} canCreate={ctx.can("products", "C")} canDelete={ctx.can("products", "D")} />
    </div>
  );
}
