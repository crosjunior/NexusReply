import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve(__dirname, "../..");

function listSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listSourceFiles(full));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".test.tsx") &&
      !entry.name.endsWith(".spec.ts")
    ) {
      results.push(full);
    }
  }
  return results;
}

describe("Tailwind ConfirmDialog platform-wide guard", () => {
  it("contains zero native browser confirm() / window.confirm() calls in src/", () => {
    const files = listSourceFiles(SRC_ROOT);
    const nativeConfirmPattern = /(?:^|[^\w.$])(?:window\.)?confirm\s*\(/;
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        if (nativeConfirmPattern.test(line)) {
          violations.push(`${path.relative(SRC_ROOT, file)}:${idx + 1}: ${trimmed}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("mounts ConfirmProvider in root layout and keeps accessible dialog semantics", () => {
    const layoutPath = path.join(SRC_ROOT, "app", "layout.tsx");
    const layoutSource = fs.readFileSync(layoutPath, "utf8");
    expect(layoutSource).toContain("ConfirmProvider");

    const dialogPath = path.join(SRC_ROOT, "components", "ui", "ConfirmDialog.tsx");
    const dialogSource = fs.readFileSync(dialogPath, "utf8");
    expect(dialogSource).toContain("<Modal");

    const modalPath = path.join(SRC_ROOT, "components", "ui", "Modal.tsx");
    const modalSource = fs.readFileSync(modalPath, "utf8");
    expect(modalSource).toContain('role="dialog"');
    expect(modalSource).toContain('aria-modal="true"');
  });
});
