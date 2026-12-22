import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getSessionContext } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { getWidgetPermission, resolveDashboardRole } from "@/lib/dashboard/roles";
import { loadProfileDashboardData } from "@/lib/dashboard/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safePdfText(input: string): string {
  return input
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fmtBrl(n: number): string {
  return `R$ ${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

/**
 * GET /api/v1/dashboard/export-pdf
 * Exporta o Relatório Executivo em PDF (somente Diretoria e Gerente Comercial).
 */
export async function GET(req: NextRequest) {
  const session = await getSessionContext();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }
  const ctx = await getCrmContext();
  const previewRole = new URL(req.url).searchParams.get("previewRole");
  const { role } = resolveDashboardRole({
    rawAccessProfile: session.accessProfile,
    profile: ctx.profile,
    legacyRole: session.role,
    isSuperAdmin: ctx.isSuperAdmin,
    isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
    previewRole,
    settings: ctx.settings,
  });

  if (getWidgetPermission(role, "export_pdf") === "none") {
    return NextResponse.json(
      { ok: false, error: "Seu perfil não tem permissão para exportar o Relatório Executivo." },
      { status: 403 },
    );
  }

  const scopeIds =
    ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const data = await loadProfileDashboardData({
    workspaceIds: scopeIds,
    role,
    userId: ctx.userId,
  });

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.04, 0.12, 0.23);
  const brand = rgb(0.23, 0.51, 0.96);
  const dark = rgb(0.11, 0.14, 0.2);
  const muted = rgb(0.4, 0.45, 0.52);
  const border = rgb(0.88, 0.9, 0.94);
  const softBg = rgb(0.96, 0.97, 0.99);

  const left = 40;
  const width = 515;
  let y = 800;

  // Cabeçalho executivo
  page.drawRectangle({ x: left, y: y - 54, width, height: 60, color: navy });
  page.drawText(safePdfText("RELATORIO EXECUTIVO COMERCIAL - NEXUSCRM"), {
    x: left + 16,
    y: y - 20,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(
    safePdfText(
      `${ctx.workspaceName}  |  Mes ref.: ${data.month_ref}  |  Gerado em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
    ),
    {
      x: left + 16,
      y: y - 38,
      size: 9,
      font: fontRegular,
      color: rgb(0.76, 0.88, 1),
    },
  );
  y -= 76;

  // 4 Cards principais
  const kpis = [
    {
      label: "PLANEJADO VS REALIZADO",
      value: fmtBrl(data.goal?.realized ?? 0),
      sub: `Meta: ${fmtBrl(data.goal?.planned ?? 0)} (${data.goal?.attainment_pct ?? 0}%)`,
    },
    {
      label: "PIPELINE ATIVO",
      value: fmtBrl(data.pipeline?.total_open ?? 0),
      sub: `Ponderado: ${fmtBrl(data.pipeline?.weighted_open ?? 0)} (${data.pipeline?.open_count ?? 0} negocios)`,
    },
    {
      label: "REUNIOES & CONVERSAO",
      value: `${data.meetings_kpi.confirmed_count} confirmadas`,
      sub: `Formulario: ${data.meetings_kpi.form_completion_pct}% | No-show sem.: ${data.meetings_kpi.no_show_week_count}`,
    },
    {
      label: "OPERACAO IA & OMNICHANNEL",
      value: `${data.omnichannel.total_30d} atend. (30d)`,
      sub: `Economia IA: ${fmtBrl(data.omnichannel.ai_savings_brl)} | Alertas: ${data.omnichannel.handoff_alerts_count}`,
    },
  ];

  const cardW = (width - 12) / 2;
  const cardH = 58;
  kpis.forEach((k, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = left + col * (cardW + 12);
    const cy = y - row * (cardH + 10);
    page.drawRectangle({ x: cx, y: cy - cardH, width: cardW, height: cardH, color: softBg, borderColor: border, borderWidth: 1 });
    page.drawText(safePdfText(k.label), { x: cx + 10, y: cy - 16, size: 7.5, font: fontBold, color: brand });
    page.drawText(safePdfText(k.value), { x: cx + 10, y: cy - 34, size: 13, font: fontBold, color: dark });
    page.drawText(safePdfText(k.sub), { x: cx + 10, y: cy - 48, size: 8, font: fontRegular, color: muted });
  });
  y -= cardH * 2 + 30;

  // Saúde do Pipeline por Etapa
  if (data.pipeline && data.pipeline.stages.length > 0) {
    page.drawText(safePdfText("SAUDE DO PIPELINE POR ETAPA"), { x: left, y, size: 10, font: fontBold, color: navy });
    y -= 16;
    for (const st of data.pipeline.stages.slice(0, 8)) {
      const line = `${st.name}: ${st.deal_count} negocio(s) | ${fmtBrl(st.total_value)}${st.stalled_count > 0 ? ` | ${st.stalled_count} parado(s) > ${st.max_days}d` : ""}`;
      page.drawText(safePdfText(line), { x: left + 8, y, size: 8.5, font: fontRegular, color: dark });
      y -= 13;
    }
    y -= 10;
  }

  // Tabela Performance da Equipe Comercial
  page.drawText(safePdfText("PERFORMANCE DA EQUIPE COMERCIAL"), { x: left, y, size: 10, font: fontBold, color: navy });
  y -= 16;

  page.drawRectangle({ x: left, y: y - 16, width, height: 18, color: navy });
  page.drawText("Executivo", { x: left + 8, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText("Meta / Realizado", { x: left + 175, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText("Ativos", { x: left + 325, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText("Reun.(Sem)", { x: left + 368, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText("FUP Atras.", { x: left + 425, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  page.drawText("Conv.", { x: left + 478, y: y - 11, size: 8, font: fontBold, color: rgb(1, 1, 1) });
  y -= 28;

  for (const ex of data.executive_performance.slice(0, 12)) {
    if (y < 70) break;
    const pctAtt = ex.planned > 0 ? Math.round((ex.realized / ex.planned) * 100) : 0;
    page.drawText(safePdfText(ex.name.slice(0, 26)), { x: left + 8, y, size: 8.5, font: fontBold, color: dark });
    page.drawText(safePdfText(`${fmtBrl(ex.realized)} / ${fmtBrl(ex.planned)} (${pctAtt}%)`), {
      x: left + 175,
      y,
      size: 8,
      font: fontRegular,
      color: dark,
    });
    page.drawText(String(ex.active_leads), { x: left + 332, y, size: 8.5, font: fontRegular, color: dark });
    page.drawText(String(ex.week_meetings), { x: left + 382, y, size: 8.5, font: fontRegular, color: dark });
    page.drawText(String(ex.overdue_fups), {
      x: left + 440,
      y,
      size: 8.5,
      font: fontBold,
      color: ex.overdue_fups > 0 ? rgb(0.8, 0.14, 0.14) : rgb(0.08, 0.52, 0.31),
    });
    page.drawText(`${ex.conversion_pct}%`, { x: left + 478, y, size: 8.5, font: fontRegular, color: dark });
    page.drawLine({ start: { x: left, y: y - 5 }, end: { x: left + width, y: y - 5 }, thickness: 0.5, color: border });
    y -= 18;
  }

  const bytes = await pdfDoc.save();
  const filename = `relatorio-executivo-${data.month_ref}.pdf`;

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
