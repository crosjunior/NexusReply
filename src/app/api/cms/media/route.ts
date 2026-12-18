import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { CMS_MEDIA_BUCKET, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_FOLDERS = new Set(["uploads", "lojas", "eventos", "campanhas", "anuncios", "paginas", "plantas", "totens", "wayfinding"]);

function sanitizeFolder(raw: string | null): string {
  const f = (raw ?? "uploads").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return ALLOWED_FOLDERS.has(f) ? f : "uploads";
}

export async function GET(req: NextRequest) {
  const { error } = await requireCmsApiAuth();
  if (error) return error;

  const prefix = sanitizeFolder(req.nextUrl.searchParams.get("prefix"));
  const db = admin();
  const { data, error: stErr } = await db.storage
    .from(CMS_MEDIA_BUCKET)
    .list(prefix, { limit: 1000, sortBy: { column: "created_at", order: "desc" } });

  if (stErr) return NextResponse.json({ error: stErr.message }, { status: 500 });

  const files = (data ?? [])
    .filter((f) => f.id)
    .map((f) => {
      const path = `${prefix}/${f.name}`;
      const url = buildPublicStorageUrl(CMS_MEDIA_BUCKET, path);
      return {
        ...f,
        path,
        url,
      };
    });

  return NextResponse.json(files);
}

export async function POST(req: NextRequest) {
  const { error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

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
  const isLargeMedia = /^(video|audio)\//i.test(file.type) || file.type === "application/pdf";
  const maxBytes = isLargeMedia ? 50 * 1024 * 1024 : 12 * 1024 * 1024;
  if (file.size > maxBytes) {
    return NextResponse.json(
      { error: `Arquivo excede o limite de ${isLargeMedia ? "50" : "12"} MB.` },
      { status: 400 },
    );
  }

  const folder = sanitizeFolder(typeof form.get("folder") === "string" ? String(form.get("folder")) : "uploads");
  const cleanName = file.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .toLowerCase();
  const path = `${folder}/${Date.now().toString(36)}-${cleanName}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const db = admin();
  const { error: upErr } = await db.storage.from(CMS_MEDIA_BUCKET).upload(path, buffer, {
    contentType: file.type || "application/octet-stream",
    cacheControl: "31536000",
    upsert: false,
  });

  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  const url = buildPublicStorageUrl(CMS_MEDIA_BUCKET, path);
  return NextResponse.json({ url, path });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { paths?: string[] };
  try {
    body = (await req.json()) as { paths?: string[] };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const paths = (body.paths ?? []).filter((p) => typeof p === "string" && !p.includes(".."));
  if (!paths.length) return NextResponse.json({ ok: true });

  const { error: rmErr } = await admin().storage.from(CMS_MEDIA_BUCKET).remove(paths);
  if (rmErr) return NextResponse.json({ error: rmErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
