import { MeetingConfirmForm } from "@/components/dashboard/MeetingConfirmModal";

export const dynamic = "force-dynamic";

interface PublicMeetingConfirmPageProps {
  searchParams?: Promise<{
    workspace_id?: string;
    slug?: string;
    contact_id?: string;
    meeting_id?: string;
  }>;
}

/**
 * Página pública do Formulário de Confirmação de Reunião (Seção 5.1).
 * Enviada pela Milla IA (WhatsApp/Instagram) para roteamento automático
 * via POST /api/v1/meetings/confirm.
 */
export default async function PublicMeetingConfirmPage({
  searchParams,
}: PublicMeetingConfirmPageProps) {
  const params = (await searchParams) ?? {};

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-charcoal-950 p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-white p-6 shadow-2xl sm:p-8 dark:border-gray-800 dark:bg-charcoal-900">
        <MeetingConfirmForm
          embedded
          workspaceId={params.workspace_id}
          workspaceSlug={params.slug}
          contactId={params.contact_id}
          meetingId={params.meeting_id}
        />
      </div>
    </main>
  );
}
