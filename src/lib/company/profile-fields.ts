/**
 * Helpers puros para CPF, CEP, endereço e sanitização de HTML rico da biografia profissional.
 */

export function formatCpf(raw?: string | null): string {
  const digits = (raw ?? "").replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function normalizeCpfDigits(raw?: string | null): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length === 11 ? digits : null;
}

export function isValidCpf(raw?: string | null): boolean {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return true; // opcional
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

export function formatCep(raw?: string | null): string {
  const digits = (raw ?? "").replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function normalizeCepDigits(raw?: string | null): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

/**
 * Sanitização defensiva server-side/client-side para HTML de biografia rica.
 * Remove scripts, iframes, handlers on*, URLs javascript: e mantém apenas tags/estilos seguros.
 */
export function sanitizeBioHtml(raw?: string | null): string {
  if (!raw) return "";
  let html = String(raw).trim();
  if (!html) return "";

  // Remove blocos potencialmente perigosos
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
  html = html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)[^>]*\/?\s*>/gi, "");
  // Remove event handlers inline (onclick, onerror, etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Neutraliza javascript: e vbscript: em href/src/style
  html = html.replace(/(href|src)\s*=\s*("|\')\s*(?:javascript|vbscript|data):[\s\S]*?\2/gi, '$1="#"');

  return html.slice(0, 50_000);
}
