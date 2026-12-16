import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Compatibilidade retroativa: Canais de Atendimento e Conexões agora vivem em abas
 * dedicadas dentro de `/app/agents` (`Agentes | Canais de Atendimento | Conexões`).
 * Preserva parâmetros de callback OAuth (`connected`, `error`, `tab`).
 */
export default async function SettingsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; tab?: string }>;
}) {
  const { connected, error, tab } = await searchParams;
  const params = new URLSearchParams();

  if (tab === "routing" || tab === "channels") {
    params.set("tab", "channels");
  } else if (tab === "webchat") {
    params.set("tab", "channels");
    params.set("channel", "webchat");
  } else {
    params.set("tab", "connections");
    if (
      tab === "whatsapp-evo" ||
      tab === "whatsapp-meta" ||
      tab === "instagram" ||
      tab === "calendar"
    ) {
      params.set("subtab", tab);
    }
  }

  if (connected) params.set("connected", connected);
  if (error) params.set("error", error);

  redirect(`/app/agents?${params.toString()}`);
}
