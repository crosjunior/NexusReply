import "server-only";
import { admin } from "@/lib/supabase/admin";
import { resolveTenantBySlug } from "@/lib/company/tenant";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import {
  createDefaultLandingConfig,
  mergeLandingWithDefaults,
  type LandingSections,
  type LandingSeo,
} from "./landing";

export interface PublicLandingPayload {
  slug: string;
  workspaceName: string;
  primaryColor: string;
  publicKey: string | null;
  whatsappNumber: string | null;
  isExampleFallback: boolean;
  seo: LandingSeo;
  sections: LandingSections;
}

export async function getPublicInstitutionalLanding(
  slug: string,
): Promise<PublicLandingPayload | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const db = admin();
  const res = await db
    .from("institutional_landings")
    .select("workspace_id, slug, is_published, seo, sections")
    .eq("slug", cleanSlug)
    .eq("is_published", true)
    .maybeSingle();

  if (!res.error && res.data) {
    const wsId = String(res.data.workspace_id);
    const enabled = await isWorkspaceModuleEnabled(wsId, "institutional_landing");
    if (!enabled) return null;
    const [wsRes, keyRes, webchatRes] = await Promise.all([
      db.from("workspaces").select("name, trade_name, brand").eq("id", wsId).maybeSingle(),
      db
        .from("workspace_public_keys")
        .select("public_key")
        .eq("workspace_id", wsId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      db.from("webchat_configs").select("whatsapp_number").eq("workspace_id", wsId).maybeSingle(),
    ]);

    const wsRow = wsRes.data as
      | { name?: string | null; trade_name?: string | null; brand?: { primary_color?: string } | null }
      | null;
    const workspaceName = wsRow?.trade_name || wsRow?.name || cleanSlug;
    const primaryColor = wsRow?.brand?.primary_color || "#4f46e5";
    const merged = mergeLandingWithDefaults(res.data.seo, res.data.sections, workspaceName);

    return {
      slug: cleanSlug,
      workspaceName,
      primaryColor,
      publicKey: keyRes.data?.public_key ? String(keyRes.data.public_key) : null,
      whatsappNumber: webchatRes.data?.whatsapp_number ? String(webchatRes.data.whatsapp_number) : null,
      isExampleFallback: false,
      seo: merged.seo,
      sections: merged.sections,
    };
  }

  // Fallback demonstrativo para `/site/exemplo` ou tenant existente sem landing publicada ainda
  const tenant = await resolveTenantBySlug(cleanSlug);
  if (!tenant?.workspaceId && cleanSlug !== "exemplo") {
    return null;
  }

  let publicKey: string | null = null;
  let whatsappNumber: string | null = null;
  if (tenant?.workspaceId) {
    const enabled = await isWorkspaceModuleEnabled(tenant.workspaceId, "institutional_landing");
    if (!enabled) return null;
    const [keyRes, webchatRes] = await Promise.all([
      db
        .from("workspace_public_keys")
        .select("public_key")
        .eq("workspace_id", tenant.workspaceId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      db.from("webchat_configs").select("whatsapp_number").eq("workspace_id", tenant.workspaceId).maybeSingle(),
    ]);
    publicKey = keyRes.data?.public_key ? String(keyRes.data.public_key) : null;
    whatsappNumber = webchatRes.data?.whatsapp_number ? String(webchatRes.data.whatsapp_number) : null;
  }

  const defaults = createDefaultLandingConfig(tenant?.companyName);
  return {
    slug: cleanSlug,
    workspaceName: tenant?.companyName ?? "[PREENCHER] Empresa Exemplo",
    primaryColor: tenant?.primaryColor || "#4f46e5",
    publicKey,
    whatsappNumber,
    isExampleFallback: true,
    seo: defaults.seo,
    sections: defaults.sections,
  };
}
