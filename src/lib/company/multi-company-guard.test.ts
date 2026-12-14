import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");

/**
 * Allowlist CONGELADA na linha de base (37b30ab / Fase 1): arquivos legados de src/
 * que já continham referências específicas antes da evolução multiempresa.
 * NÃO adicione novos arquivos aqui — generalize para config por workspace/banco.
 */
const FROZEN_LEGACY_ALLOWLIST = new Set([
  "src/app/app/admin/actions.ts",
  "src/app/app/admin/ai-actions.ts",
  "src/app/app/admin/kickoff/page.tsx",
  "src/app/app/admin/page.tsx",
  "src/app/app/admin/usage-actions.ts",
  "src/app/app/company/actions.ts",
  "src/app/app/layout.tsx",
  "src/app/kickoff/actions.ts",
  "src/app/kickoff/KickoffFormClient.tsx",
  "src/app/kickoff/page.tsx",
  "src/app/page.tsx",
  "src/components/admin/AdminUsersManager.tsx",
  "src/components/admin/KickoffResponsesViewer.tsx",
  "src/components/builder/InstagramPhoneMockup.tsx",
  "src/components/cms/CmsOverviewClient.tsx",
  "src/components/company/CompanyAdminManager.tsx",
  "src/components/company/GroupsAndProfileTabs.tsx",
  "src/components/company/WorkspaceHubClient.tsx",
  "src/components/crm/DealsBoard.tsx",
  "src/components/crm/ProductsManager.tsx",
  "src/components/knowledge/KnowledgeImageUploader.tsx",
  "src/components/queues/QueuesManager.tsx",
  "src/lib/cms/intent.ts",
  "src/lib/company/multi-company.ts",
  "src/lib/help/page-help.ts",
  "src/lib/kickoff/villamar-questions.ts",
  "src/lib/supabase/server.ts",
]);

const FORBIDDEN_RE = /\b(?:villamar|mendes|conexaoagil)\b|villamar|mendes|conexaoagil/i;

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function relPath(absPath: string): string {
  return path.relative(ROOT, absPath).replace(/\\/g, "/");
}

describe("Guarda multiempresa", () => {
  it("não permite villamar, mendes ou conexaoagil em novos arquivos de src/ fora da allowlist congelada", () => {
    const violations: string[] = [];
    const srcFiles = walkFiles(path.join(ROOT, "src")).filter((f) => !/\.test\.(ts|tsx)$/.test(f));

    for (const abs of srcFiles) {
      const rel = relPath(abs);
      if (FROZEN_LEGACY_ALLOWLIST.has(rel)) continue;
      const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (FORBIDDEN_RE.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("não permite villamar, mendes ou conexaoagil em migrations > 0022", () => {
    const violations: string[] = [];
    const migrations = walkFiles(path.join(ROOT, "supabase", "migrations"));

    for (const abs of migrations) {
      const base = path.basename(abs);
      const match = base.match(/^(\d{4})_/);
      if (!match || Number(match[1]) <= 22) continue;

      const rel = relPath(abs);
      const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (FORBIDDEN_RE.test(line)) {
          violations.push(`${rel}:${idx + 1}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
