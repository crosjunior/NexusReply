import { requireSession } from "@/lib/supabase/server";
import { loadUserProfile } from "@/lib/company/multi-company";
import { HelpCenterClient } from "@/components/onboarding/HelpCenterClient";

export const dynamic = "force-dynamic";

export default async function HelpCenterPage() {
  const { user, activeSlug } = await requireSession();
  const profile = await loadUserProfile(
    user.id,
    user.email ?? "",
    (user.user_metadata?.default_entry_mode as string | undefined) ?? null,
  );

  return (
    <HelpCenterClient
      activeSlug={activeSlug}
      profileCompleted={Boolean(profile.profile_completed_at)}
    />
  );
}
