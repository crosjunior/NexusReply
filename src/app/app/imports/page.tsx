import { Upload } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { ImportsManager, type ImportHistoryRow, type QualityMetrics } from "@/components/imports/ImportsManager";

export const dynamic = "force-dynamic";

export default async function ImportsPage() {
  const ctx = await getCrmContext();
  const db = admin();

  const [historyRes, contactsRes, companiesRes] = await Promise.all([
    db
      .from("data_imports")
      .select("id, object, file_name, status, dedupe_strategy, total_rows, created_rows, updated_rows, skipped_rows, error_rows, errors, created_ids, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("contacts")
      .select("email, phone_number")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .limit(5000),
    db
      .from("companies")
      .select("cnpj")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .limit(5000),
  ]);

  const contacts = contactsRes.data ?? [];
  const emailCounts = new Map<string, number>();
  const phoneCounts = new Map<string, number>();
  let missingEmail = 0;
  let missingPhone = 0;

  for (const c of contacts) {
    const em = (c.email as string | null)?.trim().toLowerCase();
    const ph = (c.phone_number as string | null)?.replace(/\D/g, "");
    if (!em) missingEmail++;
    else emailCounts.set(em, (emailCounts.get(em) ?? 0) + 1);
    if (!ph) missingPhone++;
    else phoneCounts.set(ph, (phoneCounts.get(ph) ?? 0) + 1);
  }

  const quality: QualityMetrics = {
    totalContacts: contacts.length,
    missingEmail,
    missingPhone,
    duplicateEmails: [...emailCounts.values()].filter((n) => n > 1).length,
    duplicatePhones: [...phoneCounts.values()].filter((n) => n > 1).length,
    totalCompanies: (companiesRes.data ?? []).length,
    missingCnpj: (companiesRes.data ?? []).filter((c) => !c.cnpj).length,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Upload}
        title="Importação e Qualidade de Dados"
        description="Importação com mapeamento, normalização, deduplicação e rollback; exportação CSV segura e diagnóstico de duplicidades."
        breadcrumb={[{ label: "Operação" }, { label: "Importação e Qualidade" }]}
      />
      <ImportsManager
        history={(historyRes.data ?? []) as ImportHistoryRow[]}
        quality={quality}
        canImport={ctx.can("imports", "C")}
        canRollback={ctx.can("imports", "D")}
      />
    </div>
  );
}
