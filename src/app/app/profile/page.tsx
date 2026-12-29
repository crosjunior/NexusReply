import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { loadUserProfile } from "@/lib/company/multi-company";
import { ProfilePageClient } from "@/components/profile/ProfilePageClient";

export const dynamic = "force-dynamic";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ onboarding?: string }>;
}) {
  const [{ user, workspaceId, activeSlug, settings }, params] = await Promise.all([
    requireSession(),
    searchParams ?? Promise.resolve({}),
  ]);

  const [profile, teamsRes] = await Promise.all([
    loadUserProfile(
      user.id,
      user.email ?? "",
      (user.user_metadata?.default_entry_mode as string | undefined) ?? null,
    ),
    admin().from("teams").select("name").eq("workspace_id", workspaceId).order("name").limit(100),
  ]);

  const teamNames = ((teamsRes.data ?? []) as Array<{ name?: string }>)
    .map((t) => t.name || "")
    .filter(Boolean);
  const rawDepts = Array.isArray((settings as Record<string, unknown> | null)?.departments)
    ? ((settings as Record<string, unknown>).departments as unknown[])
        .map((d) => String(d).trim())
        .filter(Boolean)
    : [];
  const departments = Array.from(new Set([...rawDepts, ...teamNames])).sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

  return (
    <ProfilePageClient
      profile={profile}
      departments={departments}
      activeSlug={activeSlug}
      isOnboarding={(params as { onboarding?: string })?.onboarding === "1"}
    />
  );
}
