import "server-only";
import { randomBytes } from "node:crypto";
import { admin } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { resolveAiProviderById } from "@/lib/ai/global-config";
import { AI_PROVIDER_MAP } from "@/lib/ai/providers";
import { recordAiTokenUsage } from "@/lib/ai/usage";
import { buildPublicStorageUrl } from "@/lib/webchat/avatar-processing";
import { computePriority, type Impact, type Urgency } from "@/lib/crm/sla";

const MEDIA_BUCKET = "knowledge-media";
const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MB

function extFromMime(mime: string | undefined, mediaType: string): string {
  const m = (mime ?? "").toLowerCase();
  if (m.includes("png")) return "png";
  if (m.includes("webp")) return "webp";
  if (m.includes("gif")) return "gif";
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("mp4")) return "mp4";
  if (m.includes("quicktime") || m.includes("mov")) return "mov";
  if (m.includes("webm")) return "webm";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("m4a") || m.includes("aac")) return "m4a";
  if (mediaType === "video") return "mp4";
  if (mediaType === "audio") return "ogg";
  return "jpg";
}

export async function storeInboundMediaInStorage(opts: {
  workspaceId: string;
  mediaType: "image" | "video" | "audio";
  base64: string;
  mimeType?: string;
}): Promise<{ fileUrl: string; fileName: string; fileSize: number; mimeType: string } | null> {
  try {
    const cleanB64 = opts.base64.replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) return null;
    const buffer = Buffer.from(cleanB64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_MEDIA_BYTES) return null;

    const mimeType =
      opts.mimeType?.split(";")[0].trim() ||
      (opts.mediaType === "video"
        ? "video/mp4"
        : opts.mediaType === "audio"
        ? "audio/ogg"
        : "image/jpeg");
    const ext = extFromMime(mimeType, opts.mediaType);
    const fileName = `${opts.mediaType}-${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
    const objectPath = `ticket-attachments/${opts.workspaceId}/${fileName}`;

    const db = admin();
    const { error } = await db.storage.from(MEDIA_BUCKET).upload(objectPath, buffer, {
      contentType: mimeType,
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) {
      console.warn("[media-ticket] falha ao salvar mídia no storage:", error.message);
      return null;
    }

    return {
      fileUrl: buildPublicStorageUrl(env.supabaseUrl, MEDIA_BUCKET, objectPath),
      fileName,
      fileSize: buffer.length,
      mimeType,
    };
  } catch (err) {
    console.warn("[media-ticket] erro ao gravar mídia:", err);
    return null;
  }
}

/**
 * Avalia a urgência de foto ou vídeo enviado para chamado usando modelo econômico (Gemini Flash-Lite).
 */
export async function evaluateMediaUrgency(opts: {
  workspaceId: string;
  mediaType: "image" | "video";
  mimeType: string;
  base64?: string;
  caption?: string;
}): Promise<{ urgency: Urgency; reason: string } | null> {
  try {
    const provider = await resolveAiProviderById("gemini");
    if (!provider || !opts.base64) return null;

    const cleanB64 = opts.base64.replace(/^data:[^;]+;base64,/, "").trim();
    // Evita enviar vídeos muito pesados inline (> 6 MB base64) para manter custo e latência baixos
    if (!cleanB64 || cleanB64.length > 8_000_000) return null;

    const base = (provider.baseUrl?.trim() || AI_PROVIDER_MAP.gemini.defaultBaseUrl).replace(/\/+$/, "");
    const model = "gemini-2.5-flash-lite";
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;

    const promptText =
      `Analise esta ${opts.mediaType === "video" ? "mídia de vídeo" : "imagem"} enviada em um atendimento de manutenção/suporte` +
      `${opts.caption ? ` (legenda: "${opts.caption}")` : ""}. ` +
      `Classifique a urgência em JSON estrito: {"urgency":"low|medium|high|critical","reason":"frase curta em pt-BR até 120 chars"}. ` +
      `Use critical apenas para risco imediato (incêndio, curto-circuito ativo, vazamento grave, vidro quebrado com risco), high para vazamento/defeito que impede operação, medium para reparo normal e low para dúvida estética/leve.`;

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": provider.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: promptText },
              { inlineData: { mimeType: opts.mimeType, data: cleanB64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 140 },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) return null;
    const json = await res.json();
    const parts = json?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts)
      ? parts.map((p: { text?: string }) => p.text ?? "").join("")
      : "";

    const um = json?.usageMetadata;
    await recordAiTokenUsage({
      workspaceId: opts.workspaceId,
      provider: "gemini",
      model,
      channel: "whatsapp",
      source: "media_urgency",
      inputTokens: Number(um?.promptTokenCount) || 300,
      outputTokens: Number(um?.candidatesTokenCount) || 40,
    });

    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { urgency?: string; reason?: string };
    const u = parsed.urgency;
    const urgency: Urgency =
      u === "low" || u === "medium" || u === "high" || u === "critical" ? u : "medium";
    return {
      urgency,
      reason: String(parsed.reason ?? "Avaliação automática de mídia.").slice(0, 180),
    };
  } catch {
    return null;
  }
}

const URGENCY_RANK: Record<Urgency, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/**
 * Vincula automaticamente fotos, vídeos e áudios (com transcrição) enviados recentemente
 * na conversa ao chamado recém-aberto, elevando a urgência caso a IA tenha detectado risco.
 */
export async function attachRecentConversationMediaToTicket(opts: {
  workspaceId: string;
  ticketId: string;
  contactId: string;
  conversationId: string;
  currentUrgency: Urgency;
  currentImpact: Impact;
}): Promise<{ attachedCount: number; upgradedUrgency?: Urgency }> {
  const db = admin();
  const sinceIso = new Date(Date.now() - 30 * 60_000).toISOString();

  const { data: mediaMsgs } = await db
    .from("messages")
    .select("id, kind, text, payload, created_at")
    .eq("conversation_id", opts.conversationId)
    .eq("direction", "in")
    .in("kind", ["image", "video", "audio"])
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true })
    .limit(10);

  if (!mediaMsgs || mediaMsgs.length === 0) {
    return { attachedCount: 0 };
  }

  const rowsToInsert: Array<Record<string, unknown>> = [];
  let highestUrgency: Urgency = opts.currentUrgency;

  for (const m of mediaMsgs) {
    const p = (m.payload as Record<string, unknown> | null) ?? {};
    const fileUrl = typeof p.fileUrl === "string" ? p.fileUrl : null;
    if (!fileUrl) continue;

    const aiUrg = typeof p.aiUrgency === "string" ? (p.aiUrgency as Urgency) : null;
    if (aiUrg && URGENCY_RANK[aiUrg] > URGENCY_RANK[highestUrgency]) {
      highestUrgency = aiUrg;
    }

    rowsToInsert.push({
      workspace_id: opts.workspaceId,
      ticket_id: opts.ticketId,
      contact_id: opts.contactId,
      media_type: m.kind,
      mime_type: typeof p.mimeType === "string" ? p.mimeType : typeof p.audioMimeType === "string" ? p.audioMimeType : null,
      file_url: fileUrl,
      file_name: typeof p.fileName === "string" ? p.fileName : null,
      file_size: typeof p.fileSize === "number" ? p.fileSize : null,
      transcript: typeof p.transcript === "string" ? p.transcript : null,
      ai_urgency: aiUrg,
      ai_urgency_reason: typeof p.aiUrgencyReason === "string" ? p.aiUrgencyReason : null,
    });
  }

  if (rowsToInsert.length === 0) {
    return { attachedCount: 0 };
  }

  const { error: insErr } = await db.from("ticket_attachments").insert(rowsToInsert);
  if (insErr) {
    console.warn("[media-ticket] falha ao vincular anexos no chamado:", insErr.message);
    return { attachedCount: 0 };
  }

  let upgradedUrgency: Urgency | undefined;
  if (URGENCY_RANK[highestUrgency] > URGENCY_RANK[opts.currentUrgency]) {
    upgradedUrgency = highestUrgency;
    const nextPriority = computePriority(opts.currentImpact, highestUrgency);
    await db
      .from("tickets")
      .update({ urgency: highestUrgency, priority: nextPriority })
      .eq("id", opts.ticketId)
      .eq("workspace_id", opts.workspaceId);
  }

  return { attachedCount: rowsToInsert.length, upgradedUrgency };
}
