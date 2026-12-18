import { NextRequest, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import {
  DEFAULT_ATENDIMENTO_COSTS,
  resolveCmsAllowedEmpreendimentos,
  type TipoAtendimentoCusto,
} from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_TIPOS = new Set<TipoAtendimentoCusto>([
  "sac_visitante",
  "comercial_vendas",
  "manutencao_operacoes",
]);

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  const url = new URL(req.url);
  const empreendimentoId = url.searchParams.get("empreendimentoId")?.trim() || "todos";

  if (empreendimentoId !== "todos" && !allowed.allowedIds.includes(empreendimentoId)) {
    return NextResponse.json({ error: "Sem permissão para este empreendimento." }, { status: 403 });
  }

  const db = admin();
  let query = db
    .from("config_custos_atendimento")
    .select("id, empreendimento_id, cargo, tipo_atendimento, custo_hora, minutos_poupados, ativo, atualizado_em")
    .eq("workspace_id", auth.workspaceId)
    .eq("ativo", true);

  if (empreendimentoId !== "todos") {
    query = query.eq("empreendimento_id", empreendimentoId);
  } else if (!allowed.isFullAccess && allowed.allowedIds.length > 0) {
    query = query.in("empreendimento_id", allowed.allowedIds);
  }

  const { data, error: dbErr } = await query;
  if (dbErr) {
    return NextResponse.json({ error: dbErr.message }, { status: 500 });
  }

  const rows = (data ?? []).map((r) => ({
    id: String(r.id),
    empreendimento_id: r.empreendimento_id ? String(r.empreendimento_id) : null,
    cargo: String(r.cargo),
    tipo_atendimento: r.tipo_atendimento as TipoAtendimentoCusto,
    custo_hora: Number(r.custo_hora),
    minutos_poupados: Number(r.minutos_poupados),
    ativo: Boolean(r.ativo),
  }));

  return NextResponse.json({ costs: rows });
}

interface CostUpdateItem {
  tipo_atendimento: TipoAtendimentoCusto;
  cargo?: string;
  custo_hora: number;
  minutos_poupados: number;
}

export async function PUT(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { empreendimentoId?: string | "todos" | null; items?: CostUpdateItem[] };
  try {
    body = (await req.json()) as { empreendimentoId?: string | "todos" | null; items?: CostUpdateItem[] };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ error: "Envie ao menos uma configuração de custo." }, { status: 400 });
  }

  const allowed = await resolveCmsAllowedEmpreendimentos(auth);
  const rawEmpId = body.empreendimentoId?.trim() || "todos";

  const targetEmpIds: Array<string | null> =
    rawEmpId === "todos"
      ? allowed.allowedIds.length > 0
        ? allowed.allowedIds
        : [null]
      : [rawEmpId];

  if (rawEmpId !== "todos" && !allowed.allowedIds.includes(rawEmpId)) {
    return NextResponse.json(
      { error: "Você não tem permissão para editar custos deste empreendimento." },
      { status: 403 },
    );
  }

  const db = admin();
  const nowIso = new Date().toISOString();
  const updatedRows: Array<Record<string, unknown>> = [];

  for (const item of items) {
    if (!VALID_TIPOS.has(item.tipo_atendimento)) {
      return NextResponse.json(
        { error: `tipo_atendimento inválido: ${String(item.tipo_atendimento)}` },
        { status: 400 },
      );
    }

    const custoHora = Number(item.custo_hora);
    const minutosPoupados = Number(item.minutos_poupados);
    if (!Number.isFinite(custoHora) || custoHora < 0 || custoHora > 10000) {
      return NextResponse.json({ error: "custo_hora deve ser um número válido entre 0 e 10000." }, { status: 400 });
    }
    if (!Number.isFinite(minutosPoupados) || minutosPoupados <= 0 || minutosPoupados > 480) {
      return NextResponse.json({ error: "minutos_poupados deve estar entre 1 e 480." }, { status: 400 });
    }

    const cargo = (item.cargo || DEFAULT_ATENDIMENTO_COSTS[item.tipo_atendimento].cargo).trim();

    for (const empId of targetEmpIds) {
      let findQ = db
        .from("config_custos_atendimento")
        .select("id")
        .eq("workspace_id", auth.workspaceId)
        .eq("tipo_atendimento", item.tipo_atendimento);
      findQ = empId ? findQ.eq("empreendimento_id", empId) : findQ.is("empreendimento_id", null);

      const { data: existing } = await findQ.maybeSingle();

      if (existing?.id) {
        const { data: upd, error: updErr } = await db
          .from("config_custos_atendimento")
          .update({
            cargo,
            custo_hora: custoHora,
            minutos_poupados: minutosPoupados,
            ativo: true,
            atualizado_em: nowIso,
          })
          .eq("id", existing.id)
          .select("id, empreendimento_id, cargo, tipo_atendimento, custo_hora, minutos_poupados, ativo")
          .single();

        if (updErr) {
          return NextResponse.json({ error: updErr.message }, { status: 500 });
        }
        if (upd) updatedRows.push(upd);
      } else {
        const { data: ins, error: insErr } = await db
          .from("config_custos_atendimento")
          .insert({
            workspace_id: auth.workspaceId,
            empreendimento_id: empId,
            cargo,
            tipo_atendimento: item.tipo_atendimento,
            custo_hora: custoHora,
            minutos_poupados: minutosPoupados,
            ativo: true,
            atualizado_em: nowIso,
          })
          .select("id, empreendimento_id, cargo, tipo_atendimento, custo_hora, minutos_poupados, ativo")
          .single();

        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 500 });
        }
        if (ins) updatedRows.push(ins);
      }
    }
  }

  return NextResponse.json({ ok: true, costs: updatedRows });
}
