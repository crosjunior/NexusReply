export type KickoffQuestionType = "text" | "textarea" | "radio" | "checkbox" | "scale" | "combo";

export interface KickoffQuestion {
  id: string;
  num: number;
  section: number;
  sectionTitle: string;
  sectionSubtitle: string;
  label: string;
  hint?: string;
  type: KickoffQuestionType;
  placeholder?: string;
  options?: string[];
  allowOther?: boolean;
  quickChips?: { label: string; text: string }[];
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  comboTextareaPlaceholder?: string;
}

export interface KickoffSection {
  num: number;
  title: string;
  subtitle: string;
}

export interface KickoffAnswerItem {
  id: string;
  section: string;
  question: string;
  answer: string;
}

export interface KickoffResponseRow {
  id: string;
  project_slug: string;
  name: string;
  email: string;
  role: string;
  phone: string;
  answers: KickoffAnswerItem[];
  created_at: string;
}

export const DEFAULT_KICKOFF_PROJECT_SLUG = "geral";

export function normalizeKickoffProjectSlug(raw?: string | null): string {
  const cleaned = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);

  return cleaned || DEFAULT_KICKOFF_PROJECT_SLUG;
}

export function formatProjectSlugLabel(slug: string): string {
  const normalized = normalizeKickoffProjectSlug(slug);
  return normalized
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatKickoffMarkdown(rows: KickoffResponseRow[], projectLabel?: string): string {
  const heading = projectLabel
    ? `# Respostas de Kickoff e Alinhamento — ${projectLabel}`
    : "# Respostas de Kickoff e Alinhamento";

  const header = [
    heading,
    `Exportado em: ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
    `Total de respostas: ${rows.length}`,
    "",
    "---",
    "",
  ];

  const blocks = rows.map((r, idx) => {
    const lines: string[] = [
      `## ${idx + 1}. ${r.name} (${r.role})`,
      `- **Projeto:** ${r.project_slug || DEFAULT_KICKOFF_PROJECT_SLUG}`,
      `- **E-mail:** ${r.email}`,
      `- **Telefone / WhatsApp:** ${r.phone}`,
      `- **Enviado em:** ${new Date(r.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      "",
    ];
    let lastSec = "";
    for (const item of Array.isArray(r.answers) ? r.answers : []) {
      if (item.section && item.section !== lastSec) {
        lines.push(`### ${item.section}`, "");
        lastSec = item.section;
      }
      lines.push(`**${item.question}**`, `${item.answer || "Não se aplica"}`, "");
    }
    lines.push("---", "");
    return lines.join("\n");
  });

  return [...header, ...blocks].join("\n");
}
