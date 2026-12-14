import { WebchatIframeClient } from "@/components/webchat/WebchatIframeClient";

export const dynamic = "force-dynamic";

export default async function WebchatIframePage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  return <WebchatIframeClient publicKey={key?.trim() || ""} />;
}
