function parseHex(hex?: string | null): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

function toHex([r, g, b]: [number, number, number]): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function mix(base: [number, number, number], target: [number, number, number], weightTarget: number): string {
  return toHex([
    base[0] * (1 - weightTarget) + target[0] * weightTarget,
    base[1] * (1 - weightTarget) + target[1] * weightTarget,
    base[2] * (1 - weightTarget) + target[2] * weightTarget,
  ]);
}

/**
 * Gera variáveis CSS dinâmicas a partir da cor primária/secundária cadastrada
 * no perfil da empresa (`workspaces.brand`). Retorna `{}` se nenhuma cor válida for informada.
 */
export function buildBrandCssVars(primaryHex?: string | null, secondaryHex?: string | null): Record<string, string> {
  const primary = parseHex(primaryHex);
  if (!primary) return {};
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [0, 0, 0];
  const secondary = parseHex(secondaryHex);

  return {
    "--color-brand-25": mix(primary, white, 0.96),
    "--color-brand-50": mix(primary, white, 0.92),
    "--color-brand-100": mix(primary, white, 0.84),
    "--color-brand-200": mix(primary, white, 0.68),
    "--color-brand-300": mix(primary, white, 0.48),
    "--color-brand-400": mix(primary, white, 0.28),
    "--color-brand-500": mix(primary, white, 0.14),
    "--color-brand-600": toHex(primary),
    "--color-brand-700": mix(primary, black, 0.16),
    "--color-brand-800": mix(primary, black, 0.3),
    "--color-brand-900": mix(primary, black, 0.5),
    "--color-brand-950": mix(primary, black, 0.68),
    "--color-brand-secondary": secondary ? toHex(secondary) : mix(primary, white, 0.25),
  };
}
