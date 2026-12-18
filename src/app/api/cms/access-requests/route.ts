import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { canAccessEmpreendimento, getCmsSessionContext } from "@/lib/cms/permissions";
import { decideAccessRequestById } from "@/lib/security/access-approval";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let ctx: Awaited<ReturnType<typeof getCmsSessionContext>>;
  try {
    ctx = await getCmsSessionContext();
  } catch {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const db = admin();
  const empreendimentoId = req.nextUrl.searchParams.get("empreendimentoId")?.trim() || null;

  if (empreendimentoId && !canAccessEmpreendimento(ctx, empreendimentoId)) {
    return NextResponse.json(
      { error: "Sem permissão para visualizar solicitações deste empreendimento." },
      { status: 403 },
    );
  }

  let query = db
    .from("solicitacoes_acesso_chamados")
    .select(
      "id, empreendimento_id, nome, email, telefone, unidade_identificacao, perfil_solicitado, status, criado_em",
    )
    .eq("workspace_id", ctx.workspaceId)
    .order("criado_em", { ascending: false })
    .limit(100);

  if (empreendimentoId) {
    query = query.eq("empreendimento_id", empreendimentoId);
  } else if (ctx.cmsPapel !== "admin_geral") {
    if (ctx.empreendimentosPermitidos.length === 0) {
      return NextResponse.json({ requests: [] });
    }
    query = query.in("empreendimento_id", ctx.empreendimentosPermitidos);
  }

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const list = rows ?? [];
  const empIds = Array.from(new Set(list.map((r) => String(r.empreendimento_id)).filter(Boolean)));
  const empMap = new Map<string, string>();
  if (empIds.length > 0) {
    const { data: emps } = await db
      .from("empreendimentos")
      .select("id, nome")
      .in("id", empIds);
    for (const e of emps ?? []) {
      empMap.set(String(e.id), String(e.nome ?? ""));
    }
  }

  const requests = list.map((r) => ({
    id: String(r.id),
    empreendimento_id: String(r.empreendimento_id),
    empreendimento_nome: empMap.get(String(r.empreendimento_id)) ?? "",
    nome: String(r.nome),
    email: String(r.email),
    telefone: String(r.telefone),
    unidade_identificacao: String(r.unidade_identificacao),
    perfil_solicitado: String(r.perfil_solicitado ?? "lojista"),
    status: String(r.status),
    criado_em: String(r.criado_em),
  }));

  return NextResponse.json({ requests });
}

export async function POST(req: NextRequest) {
  let ctx: Awaited<ReturnType<typeof getCmsSessionContext>>;
  try {
    ctx = await getCmsSessionContext();
  } catch {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  if (ctx.isReadOnly || ctx.cmsPapel === "visualizador") {
    return NextResponse.json(
      { error: "Seu perfil permite apenas visualização." },
      { status: 403 },
    );
  }

  let body: { id?: string; action?: string };
  try {
    body = (await req.json()) as { id?: string; action?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const id = (body.id ?? "").trim();
  const action = body.action === "approve" || body.action === "reject" ? body.action : null;
  if (!id || !action) {
    return NextResponse.json(
      { error: "Informe 'id' e 'action' ('approve' ou 'reject')." },
      { status: 400 },
    );
  }

  const db = admin();
  const { data: existing } = await db
    .from("solicitacoes_acesso_chamados")
    .select("id, workspace_id, empreendimento_id")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Solicitação não encontrada." }, { status: 404 });
  }

  if (!canAccessEmpreendimento(ctx, String(existing.empreendimento_id))) {
    return NextResponse.json(
      { error: "Sem permissão para decidir solicitações deste empreendimento." },
      { status: 403 },
    );
  }

  const decidedBy = ctx.userEmail || ctx.userId;
  const result = await decideAccessRequestById(id, action, decidedBy);
  if (!result.ok || !result.status) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, status: result.status });
}
