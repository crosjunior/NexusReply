import { Building2 } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { CompaniesManager, type CompanyRow } from "@/components/crm/CompaniesManager";

export const dynamic = "force-dynamic";

export default async function CompaniesPage() {
  const ctx = await getCrmContext();
  const db = admin();
  const [companiesRes, contactsRes, dealsRes] = await Promise.all([
    db
      .from("companies")
      .select("id, name, trade_name, cnpj, segment, size, website, phone, email, parent_id, tags, notes, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .order("name"),
    db.from("contacts").select("company_id").eq("workspace_id", ctx.workspaceId).not("company_id", "is", null),
    db.from("deals").select("company_id, value, status").eq("workspace_id", ctx.workspaceId).not("company_id", "is", null),
  ]);

  const contactCount = new Map<string, number>();
  for (const c of contactsRes.data ?? []) contactCount.set(c.company_id as string, (contactCount.get(c.company_id as string) ?? 0) + 1);
  const pipeline = new Map<string, number>();
  for (const d of dealsRes.data ?? []) {
    if (d.status === "open") pipeline.set(d.company_id as string, (pipeline.get(d.company_id as string) ?? 0) + Number(d.value || 0));
  }

  const rows: CompanyRow[] = (companiesRes.data ?? []).map((c) => ({
    ...(c as CompanyRow),
    contacts_count: contactCount.get(c.id) ?? 0,
    open_pipeline: pipeline.get(c.id) ?? 0,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Building2}
        title="Empresas e contas"
        description="Cadastro B2B com CNPJ validado, hierarquia matriz/filial, contatos e pipeline vinculados."
        breadcrumb={[{ label: "CRM" }, { label: "Empresas" }]}
      />
      <CompaniesManager
        initial={rows}
        canCreate={ctx.can("companies", "C")}
        canEdit={ctx.can("companies", "U")}
        canDelete={ctx.can("companies", "D")}
      />
    </div>
  );
}
