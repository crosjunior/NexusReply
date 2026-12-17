import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { loadCalendarWorkspaceAction } from "./actions";
import { NativeCalendarWorkspace } from "@/components/calendar/NativeCalendarWorkspace";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const initialTab =
    sp.tab === "hours" ? "hours" : sp.tab === "integrations" ? "integrations" : "agenda";

  const res = await loadCalendarWorkspaceAction();
  const initialData =
    res.ok && res.data
      ? res.data
      : {
          appointments: [],
          blocks: [],
          schedules: [],
          connections: [],
          members: [],
          contacts: [],
          nextSlots: [],
          reminderEnabled: true,
          googleConfigured: false,
          microsoftConfigured: false,
          isAdmin: false,
          currentUserId: "",
          schemaReady: false,
        };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={CalendarDays}
        title="Agenda & Disponibilidade"
        description="Gerencie a agenda interna por setor ou por usuário, horários de atendimento, importações (.ics, Excel, CSV) e integrações Google/Outlook consultadas em tempo real pelo Agente IA."
        breadcrumb={[{ label: "Comercial" }, { label: "Agenda" }]}
      />
      <NativeCalendarWorkspace initialData={initialData} initialTab={initialTab} />
    </div>
  );
}
