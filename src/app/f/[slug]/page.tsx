import { PublicFormClient } from "@/components/forms/PublicFormClient";

export const dynamic = "force-dynamic";

export default async function PublicFormPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ t?: string; workspace_id?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as { t?: string; workspace_id?: string }),
  ]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-charcoal-950 p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-3xl border border-white/10 bg-white p-6 shadow-2xl sm:p-8 dark:border-gray-800 dark:bg-charcoal-900">
        <PublicFormClient slug={slug} token={sp.t} workspaceId={sp.workspace_id} />
      </div>
    </main>
  );
}
