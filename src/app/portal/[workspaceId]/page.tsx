import { notFound } from "next/navigation";
import { admin } from "@/lib/supabase/admin";
import { PortalClient } from "./PortalClient";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) notFound();
  const { data: ws } = await admin()
    .from("workspaces")
    .select("id, name, trade_name, brand, settings, is_blocked, privacy_policy_url")
    .eq("id", workspaceId)
    .maybeSingle();
  const settings = (ws?.settings as Record<string, unknown>) ?? {};
  if (!ws || ws.is_blocked || settings.portal_enabled === false) notFound();
  const brand = (ws.brand as { primary_color?: string; logo_url?: string; portal_greeting?: string }) ?? {};

  return (
    <PortalClient
      workspaceId={ws.id}
      companyName={ws.trade_name || ws.name}
      primaryColor={brand.primary_color || "#7c3aed"}
      logoUrl={brand.logo_url || null}
      greeting={brand.portal_greeting || "Como podemos ajudar? Abra uma solicitação ou acompanhe um chamado existente."}
      privacyUrl={ws.privacy_policy_url}
    />
  );
}
