import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { CMS_MEDIA_BUCKET } from "@/lib/cms-v2/server";
import { getActiveMerchantSession } from "@/lib/portal/merchant-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

export async function POST(req: NextRequest) {
  const session = await getActiveMerchantSession();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Envio multipart inválido." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Arquivo obrigatório." }, { status: 400 });
  }

  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    return NextResponse.json(
      { error: "Envie apenas imagens (JPG, PNG, WebP ou AVIF)." },
      { status: 400 },
    );
  }

  const maxBytes = 6 * 1024 * 1024;
  if (file.size > maxBytes) {
    return NextResponse.json({ error: "A imagem excede o limite de 6 MB." }, { status: 400 });
  }

  const cleanName = file.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .toLowerCase();
  const safeStoreId = session.storeItemId.replace(/[^a-zA-Z0-9-]/g, "");
  const path = `lojas/m-${safeStoreId}-${Date.now().toString(36)}-${cleanName}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const { error: upErr } = await admin().storage.from(CMS_MEDIA_BUCKET).upload(path, buffer, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  });

  if (upErr) {
    return NextResponse.json({ error: upErr.message }, { status: 500 });
  }

  const url = buildPublicStorageUrl(CMS_MEDIA_BUCKET, path);
  return NextResponse.json({ url, path });
}
