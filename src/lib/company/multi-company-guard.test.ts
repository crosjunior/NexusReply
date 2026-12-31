import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");

/**
 * Allowlist reduzida na Etapa 1 (Generalização Multiempresa):
 * apenas o fallback centralizado único de SuperAdmin em `src/lib/platform/super-admin.ts`
 * (usado somente se `SUPER_ADMIN_EMAILS` não estiver definida no ambiente).
 * NÃO adicione novos arquivos aqui — generalize para config por workspace/banco/env.
 */
const FROZEN_LEGACY_ALLOWLIST = new Set([
  "src/lib/platform/super-admin.ts",
  "src/app/lp/[slug]/grupo-mendes/page.tsx",
  "src/app/lp/[slug]/route.ts",
  "src/components/portal/EnterprisePortalHeader.tsx",
  "src/components/portal/GrupoMendesPageClient.tsx",
  "src/lib/portal/fallback-stores.json",
  "src/lib/portal/stores.ts",
  "src/lib/wayfinding/praiamar-2p-plan.json",
]);

/**
 * Migrations históricas já aplicadas em produção (não devem ser editadas).
 * NÃO adicione novas migrations aqui — seeds específicos de cliente devem ser
 * feitos via config/admin ou scripts fora de supabase/migrations/.
 */
const FROZEN_LEGACY_MIGRATIONS = new Set([
  "0054_villamar_nova_landing_cms.sql",
  "0057_grupo_mendes_incremental_delta.sql",
  "0063_store_landing_pages_and_merchant_portal.sql",
  "0064_relationship_module_and_improvement_radar.sql",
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
      if (FROZEN_LEGACY_MIGRATIONS.has(base)) continue;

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
