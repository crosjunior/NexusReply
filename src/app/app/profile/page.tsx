import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { loadUserProfile } from "@/lib/company/multi-company";
import { normalizeProfile, PROFILES } from "@/lib/crm/rbac";
import { ProfilePageClient } from "@/components/profile/ProfilePageClient";

export const dynamic = "force-dynamic";

const DEFAULT_COMPANY_ROLES = [
  "Administrador Global",
  "Administrador",
  "Diretor Comercial",
  "Gerente Comercial",
  "Executivo Comercial",
  "Analista Comercial",
  "Coordenador",
  "Supervisor",
  "Atendente",
];

export default async function ProfilePage({
  searchParams,
}: {
  searchParams?: Promise<{ onboarding?: string }>;
}) {
  const [{ user, workspaceId, activeSlug, settings, accessProfile, role, workspace }, params] =
    await Promise.all([requireSession(), searchParams ?? Promise.resolve({})]);

  const [profile, teamsRes, membersRolesRes] = await Promise.all([
    loadUserProfile(
      user.id,
      user.email ?? "",
      (user.user_metadata?.default_entry_mode as string | undefined) ?? null,
    ),
    admin().from("teams").select("name").eq("workspace_id", workspaceId).order("name").limit(100),
    admin()
      .from("workspace_members")
      .select("job_title")
      .eq("workspace_id", workspaceId)
      .not("job_title", "is", null)
      .limit(300),
  ]);

  const settingsObj = (settings as Record<string, unknown> | null) ?? {};

  const teamNames = ((teamsRes.data ?? []) as Array<{ name?: string }>)
    .map((t) => (t.name || "").trim())
    .filter(Boolean);
  const rawDepts = Array.isArray(settingsObj.departments)
    ? (settingsObj.departments as unknown[]).map((d) => String(d).trim()).filter(Boolean)
    : [];
  const departments = Array.from(new Set([...rawDepts, ...teamNames])).sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

  const memberJobTitles = ((membersRolesRes.data ?? []) as Array<{ job_title?: string | null }>)
    .map((m) => (m.job_title || "").trim())
    .filter(Boolean);
  const rawRoles = Array.isArray(settingsObj.job_titles)
    ? (settingsObj.job_titles as unknown[]).map((r) => String(r).trim()).filter(Boolean)
    : Array.isArray(settingsObj.roles)
      ? (settingsObj.roles as unknown[]).map((r) => String(r).trim()).filter(Boolean)
      : [];
  const jobTitles = Array.from(
    new Set([
      ...rawRoles,
      ...memberJobTitles,
      ...(rawRoles.length === 0 && memberJobTitles.length === 0 ? DEFAULT_COMPANY_ROLES : []),
      ...(profile.job_title?.trim() ? [profile.job_title.trim()] : []),
    ]),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const normalized = workspace.isSuperAdmin
    ? "administrador"
    : normalizeProfile(accessProfile ?? undefined, role ?? undefined);
  const profileMeta = PROFILES.find((p) => p.key === normalized);
  const accessProfileLabel = workspace.isSuperAdmin
    ? "Admin Global da Plataforma"
    : (profileMeta?.name ?? accessProfile ?? "Usuário");

  return (
    <ProfilePageClient
      profile={profile}
      departments={departments.length > 0 ? departments : ["Comercial"]}
      jobTitles={jobTitles}
      accessProfileLabel={accessProfileLabel}
      accessProfileDescription={
        workspace.isSuperAdmin
          ? "Acesso administrativo irrestrito em toda a plataforma."
          : profileMeta?.description ?? null
      }
      activeSlug={activeSlug}
      isOnboarding={(params as { onboarding?: string })?.onboarding === "1"}
    />
  );
}
