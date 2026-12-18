import { NextRequest, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveCmsAllowedEmpreendimentos } from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  const url = new URL(req.url);
  const empreendimentoId = url.searchParams.get("empreendimentoId")?.trim() || "";
  const search = url.searchParams.get("q")?.trim().toLowerCase() || "";

  if (!allowed.isFullAccess && allowed.allowedIds.length === 0) {
    return NextResponse.json({
      contacts: [],
      empreendimentos: [],
    });
  }

  if (empreendimentoId && empreendimentoId !== "todos" && !allowed.allowedIds.includes(empreendimentoId)) {
    return NextResponse.json(
      { error: "Você não tem permissão para visualizar contatos deste empreendimento." },
      { status: 403 },
    );
  }

  const db = admin();
  let query = db
    .from("contatos_autenticados")
    .select(
      "id, workspace_id, empreendimento_id, nome, razao_ou_fantasia, documento_cpf_cnpj, email, telefone, perfil, unidade_identificacao, autorizado_chamados, ultima_validacao_otp_em, sessao_confiavel_ate, revogado_em, criado_em, atualizado_em",
    )
    .eq("workspace_id", auth.workspaceId)
    .order("atualizado_em", { ascending: false })
    .limit(1000);

  if (empreendimentoId && empreendimentoId !== "todos") {
    query = query.eq("empreendimento_id", empreendimentoId);
  } else if (!allowed.isFullAccess) {
    query = query.in("empreendimento_id", allowed.allowedIds);
  }

  const { data, error: dbErr } = await query;
  if (dbErr) {
    return NextResponse.json({ error: dbErr.message }, { status: 500 });
  }

  const empMap = new Map(allowed.empreendimentos.map((e) => [e.id, e]));

  let rows = (data ?? []).map((r) => {
    const emp = empMap.get(String(r.empreendimento_id));
    return {
      ...r,
      empreendimento_nome: emp?.nome ?? "Empreendimento",
      empreendimento_slug: emp?.slug ?? "",
    };
  });

  if (search) {
    rows = rows.filter(
      (r) =>
        String(r.nome ?? "").toLowerCase().includes(search) ||
        String(r.email ?? "").toLowerCase().includes(search) ||
        String(r.telefone ?? "").toLowerCase().includes(search) ||
        String(r.unidade_identificacao ?? "").toLowerCase().includes(search) ||
        String(r.razao_ou_fantasia ?? "").toLowerCase().includes(search),
    );
  }

  return NextResponse.json({
    contacts: rows,
    empreendimentos: allowed.empreendimentos,
    canWrite: auth.canWrite,
  });
}
