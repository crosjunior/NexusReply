import "server-only";
import { admin } from "@/lib/supabase/admin";

export type ChannelKey = "whatsapp" | "instagram" | "site";
export type TemplateChannel = "all" | ChannelKey;

export interface ActiveChannelOption {
  id: ChannelKey;
  shortLabel: string;
  onlyLabel: string;
  active: boolean;
}

export interface WorkspaceActiveChannels {
  hasWhatsapp: boolean;
  hasInstagram: boolean;
  hasSite: boolean;
  activeChannels: ActiveChannelOption[];
}

export async function loadWorkspaceActiveChannels(workspaceId: string): Promise<WorkspaceActiveChannels> {
  const db = admin();

  const [waRes, igRes, webchatRes] = await Promise.all([
    db
      .from("whatsapp_accounts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .not("phone_number_id", "like", "deleted:%"),
    db
      .from("ig_accounts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "active"),
    db
      .from("webchat_configs")
      .select("is_enabled")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);

  const hasWhatsapp = (waRes.count ?? 0) > 0;
  const hasInstagram = (igRes.count ?? 0) > 0;
  const hasSite = Boolean(webchatRes.data?.is_enabled);

  const list: ActiveChannelOption[] = [];
  if (hasWhatsapp) {
    list.push({ id: "whatsapp", shortLabel: "WhatsApp", onlyLabel: "Somente WhatsApp", active: true });
  }
  if (hasInstagram) {
    list.push({ id: "instagram", shortLabel: "Instagram", onlyLabel: "Somente Instagram", active: true });
  }
  if (hasSite) {
    list.push({ id: "site", shortLabel: "Chatbot do Site", onlyLabel: "Somente Chatbot do Site", active: true });
  }

  // Fallback para workspaces recem-criados sem nenhum canal conectado ainda
  if (list.length === 0) {
    list.push(
      { id: "whatsapp", shortLabel: "WhatsApp", onlyLabel: "Somente WhatsApp", active: false },
      { id: "instagram", shortLabel: "Instagram", onlyLabel: "Somente Instagram", active: false },
    );
  }

  return {
    hasWhatsapp,
    hasInstagram,
    hasSite,
    activeChannels: list,
  };
}
