import { listMessageTemplates } from "./actions";
import { TemplatesManager } from "@/components/templates/TemplatesManager";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const { templates, migrationPending } = await listMessageTemplates();
  return <TemplatesManager initialTemplates={templates} migrationPending={migrationPending} />;
}
