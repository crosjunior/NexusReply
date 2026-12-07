import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import type { KickoffResponseRow } from "@/lib/kickoff/villamar-questions";
import { KickoffResponsesViewer } from "@/components/admin/KickoffResponsesViewer";

export const dynamic = "force-dynamic";

export default async function AdminKickoffPage() {
  const { user, workspace } = await requireSession();

  if (!workspace.isSuperAdmin || user.email?.toLowerCase() !== "carlos@conexaoagil.com.br") {
    redirect("/app");
  }

  const { data, error } = await admin()
    .from("kickoff_responses")
    .select("id, project_slug, name, email, role, phone, answers, created_at")
    .eq("project_slug", "villamar")
    .order("created_at", { ascending: false })
    .limit(200);

  const responses = error ? [] : ((data ?? []) as KickoffResponseRow[]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/app/admin" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Console Global
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-zinc-900">Respostas de Kickoff — Shopping Villamar</h1>
              <p className="text-xs text-zinc-500">
                {responses.length} resposta(s) enviada(s) pelo formulário público <code className="rounded bg-zinc-100 px-1">/kickoff</code>
              </p>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          A tabela <code>kickoff_responses</code> ainda aguarda execução da migration <code>0016_kickoff_responses.sql</code> em produção.
        </div>
      )}

      <KickoffResponsesViewer responses={responses} publicUrl={`${env.appUrl}/kickoff`} />
    </div>
  );
}
