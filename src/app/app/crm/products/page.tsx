import { Package } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { ProductsManager, type ProductRow } from "@/components/crm/ProductsManager";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const ctx = await getCrmContext();
  const { data } = await admin()
    .from("products")
    .select("id, name, sku, kind, category, price, currency, recurrence, sla_hours, description, documentation_url, status")
    .eq("workspace_id", ctx.workspaceId)
    .order("name");

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Package}
        title="Produtos e serviços"
        description="Catálogo com SKU, preço, recorrência e SLA — usado em negócios, chamados e pelo Agente de IA."
        breadcrumb={[{ label: "CRM" }, { label: "Produtos e serviços" }]}
      />
      <ProductsManager initial={(data ?? []) as ProductRow[]} canEdit={ctx.can("products", "U")} canCreate={ctx.can("products", "C")} canDelete={ctx.can("products", "D")} />
    </div>
  );
}
