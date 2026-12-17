import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { evaluateErrorCenterAccess } from "@/lib/errors/service";
import {
  AVATAR_MAX_BYTES,
  buildPublicStorageUrl,
  detectImageMimeFromMagicBytes,
  type AvatarMimeType,
} from "@/lib/webchat/avatar-processing";

const MIME_TO_EXT: Record<AvatarMimeType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "knowledge-media";

export async function POST(req: Request) {
  try {
    const session = await requireSession();
    const access = evaluateErrorCenterAccess({
      email: session.user.email,
      isSuperAdmin: session.workspace.isSuperAdmin,
      isReadOnlyGroupViewer: session.isReadOnlyGroupViewer,
      accessProfile: session.accessProfile,
      role: session.role,
    });

    if (!access.allowed) {
      return NextResponse.json(
        { error: "Acesso restrito a administradores da empresa ou da plataforma." },
        { status: 403 },
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Envie uma imagem de print válida." }, { status: 400 });
    }

    if (file.size === 0) {
      return NextResponse.json({ error: "O arquivo de imagem está vazio." }, { status: 400 });
    }
    if (file.size > AVATAR_MAX_BYTES) {
      return NextResponse.json(
        { error: "A imagem excede o limite de 5 MB. Reduza o tamanho e tente novamente." },
        { status: 413 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const detectedMime = detectImageMimeFromMagicBytes(bytes);
    if (!detectedMime) {
      return NextResponse.json(
        { error: "Formato não suportado. Envie PNG, JPG, WebP ou GIF." },
        { status: 400 },
      );
    }

    const rawWs = formData.get("workspaceId");
    const targetWorkspaceId =
      access.scope === "platform" && typeof rawWs === "string" && rawWs.trim()
        ? rawWs.trim()
        : session.workspaceId;

    const ext = MIME_TO_EXT[detectedMime];
    const objectPath = `error-prints/${targetWorkspaceId}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
    const db = admin();
    const { error: uploadErr } = await db.storage.from(BUCKET).upload(objectPath, bytes, {
      contentType: detectedMime,
      cacheControl: "31536000",
      upsert: false,
    });

    if (uploadErr) {
      console.error("[admin/errors/screenshot] erro no upload:", uploadErr.message);
      return NextResponse.json({ error: "Falha ao salvar o print no armazenamento." }, { status: 500 });
    }

    const url = buildPublicStorageUrl(env.supabaseUrl, BUCKET, objectPath);
    return NextResponse.json({ ok: true, url, bytes: bytes.byteLength, mime: detectedMime });
  } catch (err) {
    console.error("[admin/errors/screenshot] erro inesperado:", err);
    return NextResponse.json({ error: "Não foi possível enviar o print agora." }, { status: 500 });
  }
}
