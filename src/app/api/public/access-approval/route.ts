import { NextResponse, type NextRequest } from "next/server";
import {
  decideAccessRequestByToken,
  getAccessRequestPreviewByToken,
} from "@/lib/security/access-approval";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return NextResponse.json({ error: "Token obrigatório." }, { status: 400 });
  }

  const preview = await getAccessRequestPreviewByToken(token);
  if (!preview) {
    return NextResponse.json({ error: "Solicitação não encontrada." }, { status: 404 });
  }

  return NextResponse.json({ request: preview });
}

export async function POST(req: NextRequest) {
  let body: { token?: string; action?: string };
  try {
    body = (await req.json()) as { token?: string; action?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const token = (body.token ?? "").trim();
  const action = body.action === "approve" || body.action === "reject" ? body.action : null;

  if (!token || !action) {
    return NextResponse.json(
      { error: "Informe 'token' e 'action' ('approve' ou 'reject')." },
      { status: 400 },
    );
  }

  const result = await decideAccessRequestByToken(token, action);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, status: result.status });
}
