import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Compatibilidade retroativa: Conexões e Roteamento agora vivem em abas dedicadas
 * dentro de `/app/agents` (`Agentes | Conexões | Roteamento por Canal`).
 * Preserva parâmetros de callback OAuth (`connected`, `error`, `tab`).
 */
export default async function SettingsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; tab?: string }>;
}) {
  const { connected, error, tab } = await searchParams;
  const params = new URLSearchParams();

  if (tab === "routing") {
    params.set("tab", "routing");
  } else {
    params.set("tab", "connections");
    if (
      tab === "whatsapp-evo" ||
      tab === "whatsapp-meta" ||
      tab === "instagram" ||
      tab === "webchat" ||
      tab === "calendar"
    ) {
      params.set("subtab", tab);
    }
  }

  if (connected) params.set("connected", connected);
  if (error) params.set("error", error);

  redirect(`/app/agents?${params.toString()}`);
}
