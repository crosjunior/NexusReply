import { requireSession } from "@/lib/supabase/server";
import { loadUserProfile } from "@/lib/company/multi-company";
import { getProfileAccessPolicy } from "@/lib/crm/profile-access";
import { HelpCenterClient } from "@/components/onboarding/HelpCenterClient";

export const dynamic = "force-dynamic";

export default async function HelpCenterPage() {
  const { user, activeSlug, accessProfile, role, workspace } = await requireSession();
  const profile = await loadUserProfile(
    user.id,
    user.email ?? "",
    (user.user_metadata?.default_entry_mode as string | undefined) ?? null,
  );
  const policy = getProfileAccessPolicy(accessProfile ?? role, workspace.isSuperAdmin);
  const allowedRoutes = policy.allowedHrefs === "*" ? ["*"] : policy.allowedHrefs;

  return (
    <HelpCenterClient
      activeSlug={activeSlug}
      profileCompleted={Boolean(profile.profile_completed_at)}
      allowedRoutes={allowedRoutes}
      isSuperAdmin={workspace.isSuperAdmin}
      profileKey={policy.key}
    />
  );
}
