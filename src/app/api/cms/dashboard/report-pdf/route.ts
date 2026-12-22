import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { getSessionContext } from "@/lib/supabase/server";
import { filterActiveCompanies } from "@/lib/company/rules";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { isAnyWorkspaceModuleEnabled, isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { formatTrackedLinkDisplay } from "@/lib/cms/link-display";
import {
  computeRecurrenceDashboard,
  resolveCmsAllowedEmpreendimentos,
  type CompanyScopeDescriptor,
  type DashboardPeriod,
} from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PERIODS = new Set<DashboardPeriod>(["7d", "30d", "mes_anterior", "personalizado"]);

/** Remove caracteres fora do WinAnsi para evitar falhas de codificação em fontes padrão do pdf-lib. */
function safePdfText(input: string): string {
  return input
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatBrl(value: number): string {
  return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function GET(req: NextRequest) {
  const [{ auth, error }, session] = await Promise.all([requireCmsApiAuth(), getSessionContext()]);
  if (error) return error;

  const url = new URL(req.url);
  const empreendimentoId = url.searchParams.get("empreendimentoId")?.trim() || "todos";
  const rawPeriod = (url.searchParams.get("period")?.trim() || "30d") as DashboardPeriod;
  const period: DashboardPeriod = VALID_PERIODS.has(rawPeriod) ? rawPeriod : "30d";
  const startDate = url.searchParams.get("startDate")?.trim() || null;
  const endDate = url.searchParams.get("endDate")?.trim() || null;

  const viewMode = session?.viewMode === "workspace" ? "workspace" : "company";
  const activeCompaniesRaw = filterActiveCompanies(session?.accessibleCompanies ?? []);
  const selectedIds = session?.selectedWorkspaceIds?.length
    ? session.selectedWorkspaceIds
    : [auth.workspaceId];

  const [allowedContext, activeCompaniesWithFlags, relationshipEnabled] = await Promise.all([
    resolveCmsAllowedEmpreendimentos(auth),
    Promise.all(
      activeCompaniesRaw.map(async (c): Promise<CompanyScopeDescriptor> => ({
        workspaceId: c.workspaceId,
        slug: c.slug ?? null,
        name: c.name,
        tradeName: c.tradeName,
        isActive: c.isActive !== false,
        relationshipEnabled: await isWorkspaceModuleEnabled(c.workspaceId, "relationship"),
      })),
    ),
    viewMode === "workspace"
      ? isAnyWorkspaceModuleEnabled(selectedIds, "relationship")
      : Promise.resolve(isGlobalModuleEnabled(session?.settings, "relationship")),
  ]);

  const activeCompany: CompanyScopeDescriptor = {
    workspaceId: auth.workspaceId,
    slug: session?.activeSlug ?? null,
    name: session?.workspaceName ?? null,
    tradeName: session?.workspaceName ?? null,
    isActive: true,
    relationshipEnabled: isGlobalModuleEnabled(session?.settings, "relationship"),
  };

  const data = await computeRecurrenceDashboard({
    workspaceId: auth.workspaceId,
    empreendimentoId,
    allowedContext,
    period,
    startDate,
    endDate,
    viewMode,
    activeCompany,
    activeCompanies: activeCompaniesWithFlags,
    relationshipEnabled,
  });

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const dark = rgb(0.11, 0.14, 0.2);
  const muted = rgb(0.4, 0.45, 0.52);
  const accent = rgb(0.13, 0.38, 0.82);
  const green = rgb(0.08, 0.52, 0.31);
  const border = rgb(0.86, 0.89, 0.93);
  const bgSoft = rgb(0.96, 0.97, 0.99);

  let y = 795;
  const left = 42;
  const width = 511;

  // Cabeçalho
  page.drawRectangle({ x: left, y: y - 48, width, height: 58, color: accent });
  page.drawText(safePdfText("RELATORIO EXECUTIVO - DASHBOARD DE RECORRENCIA IA"), {
    x: left + 14,
    y: y - 18,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(
    safePdfText(
      `Empreendimento: ${data.empreendimentoNome}  |  Periodo: ${data.range.label} (${data.range.startDate} a ${data.range.endDate})`,
    ),
    {
      x: left + 14,
      y: y - 36,
      size: 9,
      font: fontRegular,
      color: rgb(0.9, 0.94, 1),
    },
  );
  y -= 72;

  const drawSection = (title: string, lines: string[], highlight?: string) => {
    const boxHeight = 32 + lines.length * 15 + (highlight ? 18 : 0);
    page.drawRectangle({
      x: left,
      y: y - boxHeight,
      width,
      height: boxHeight,
      color: bgSoft,
      borderColor: border,
      borderWidth: 1,
    });

    page.drawText(safePdfText(title), {
      x: left + 12,
      y: y - 18,
      size: 11,
      font: fontBold,
      color: dark,
    });

    let lineY = y - 35;
    if (highlight) {
      page.drawText(safePdfText(highlight), {
        x: left + 12,
        y: lineY,
        size: 11,
        font: fontBold,
        color: green,
      });
      lineY -= 17;
    }

    for (const line of lines) {
      page.drawText(safePdfText(line).slice(0, 96), {
        x: left + 12,
        y: lineY,
        size: 9,
        font: fontRegular,
        color: muted,
      });
      lineY -= 15;
    }

    y -= boxHeight + 12;
  };

  let sectionIndex = 1;

  // KPI 1
  const topLinkLines =
    data.kpi1Cliques.topLinks.length > 0
      ? data.kpi1Cliques.topLinks.map((l, idx) => {
          const disp = formatTrackedLinkDisplay(l);
          return `${idx + 1}. ${disp.title} (${disp.categoryLabel}) - ${l.total_cliques} cliques | ${disp.displayUrl.slice(0, 44)}`;
        })
      : ["Nenhum link rastreado clicado no periodo."];
  drawSection(
    `${sectionIndex++}. Cliques Rastreados (Prova de Trafego)`,
    [
      `Total de Cliques: ${data.kpi1Cliques.totalCliques}   |   Envios: ${data.kpi1Cliques.totalEnvios}   |   CTR: ${data.kpi1Cliques.ctrPercent}%`,
      "Top 3 Links:",
      ...topLinkLines,
    ],
  );

  // KPI 2 (somente se modulo Relacionamento estiver ativo)
  if (data.relationshipEnabled) {
    const catSummary =
      data.kpi2Chamados.byCategory.length > 0
        ? data.kpi2Chamados.byCategory.map((c) => `${c.category}: ${c.count}`).join(" | ")
        : "Sem chamados registrados no periodo.";
    drawSection(`${sectionIndex++}. Chamados Abertos via IA & SLA`, [
      `Total de Chamados via IA: ${data.kpi2Chamados.total}   |   Dentro do SLA: ${data.kpi2Chamados.dentroSlaPercent}%`,
      `Por categoria: ${catSummary}`,
    ]);
  }

  // KPI 3
  drawSection(`${sectionIndex++}. Reunioes Agendadas & Funil Comercial`, [
    `Reunioes: ${data.kpi3Reunioes.totalReunioes} (${data.kpi3Reunioes.reunioesSolicitadas} solicitadas, ${data.kpi3Reunioes.reunioesConfirmadas} confirmadas)`,
    `Leads capturados: ${data.kpi3Reunioes.totalLeads}   |   Conversao do funil: ${data.kpi3Reunioes.conversaoPercent}%`,
  ]);

  // KPI 4 & KPI 5 (somente se modulo Relacionamento estiver ativo)
  if (data.relationshipEnabled) {
    const demandLines =
      data.kpi4RadarDemandas.topDemands.length > 0
        ? data.kpi4RadarDemandas.topDemands.map(
            (d, idx) => `${idx + 1}. (${d.occurrences}x) ${d.question.slice(0, 74)}`,
          )
        : ["Nenhuma pergunta sem resposta pendente no periodo."];
    drawSection(`${sectionIndex++}. Perguntas Sem Resposta (Radar de Melhorias)`, [
      `Total de fallbacks registrados: ${data.kpi4RadarDemandas.totalFallbacks} (${data.kpi4RadarDemandas.openQuestionsCount} topicos em aberto)`,
      ...demandLines,
    ]);

    const ecoLines = data.kpi5Economia.breakdown.map(
      (b) =>
        `- ${b.cargo}: ${b.atendimentos} atend. x ${b.minutos_poupados} min @ ${formatBrl(b.custo_hora)}/h = ${b.horas_poupadas}h (${formatBrl(b.valor_economizado)})`,
    );
    drawSection(
      `${sectionIndex++}. Economia de Atendimento (ROI Operacional)`,
      [
        `Atendimentos 100% resolvidos pela IA: ${data.kpi5Economia.totalAtendimentosIa}`,
        ...ecoLines,
      ],
      `Total Economizado: ${formatBrl(data.kpi5Economia.valorEconomizadoBrl)}   |   Horas Poupadas: ${data.kpi5Economia.horasPoupadas}h`,
    );
  }

  // Rodapé
  page.drawText(
    safePdfText(`Gerado em ${new Date().toLocaleString("pt-BR")} por ${auth.email} - NexusReply`),
    {
      x: left,
      y: 28,
      size: 8,
      font: fontRegular,
      color: muted,
    },
  );

  const pdfBytes = await pdfDoc.save();
  const safeSlug = data.empreendimentoNome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const fileName = `relatorio-executivo-${safeSlug || "grupo"}-${data.range.startDate}-${data.range.endDate}.pdf`;

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
