import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { env } from "@/lib/env";
import {
  AVATAR_MAX_BYTES,
  buildPublicStorageUrl,
  detectImageMimeFromMagicBytes,
  extensionForAvatarMime,
} from "@/lib/webchat/avatar-processing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRODUCT_MEDIA_BUCKET = "knowledge-media";

export async function POST(req: NextRequest) {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", "C");

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "Envio multipart inválido." }, { status: 400 });
    }

    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Selecione um arquivo de imagem." }, { status: 400 });
    }

    if (file.size > AVATAR_MAX_BYTES) {
      return NextResponse.json(
        { error: "A imagem final ainda excede 5 MB após a redução. Tente um arquivo menor." },
        { status: 400 },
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

    const ext = extensionForAvatarMime(detectedMime);
    const objectPath = `product-images/${ctx.workspaceId}/${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;

    const db = admin();
    const { error: upErr } = await db.storage.from(PRODUCT_MEDIA_BUCKET).upload(objectPath, bytes, {
      contentType: detectedMime,
      cacheControl: "31536000",
      upsert: false,
    });

    if (upErr) {
      return NextResponse.json(
        { error: `Falha ao salvar imagem no storage: ${upErr.message}` },
        { status: 500 },
      );
    }

    const url = buildPublicStorageUrl(env.supabaseUrl, PRODUCT_MEDIA_BUCKET, objectPath);
    return NextResponse.json({
      ok: true,
      url,
      path: objectPath,
      contentType: detectedMime,
      size: file.size,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Não foi possível enviar a imagem do item.";
    const status = /permissão|não autenticado|acesso/i.test(message) ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
