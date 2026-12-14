/**
 * Helper centralizado de SuperAdmin e e-mail de suporte da plataforma.
 *
 * Em produção, configure `SUPER_ADMIN_EMAILS` (lista separada por vírgula) e
 * `NEXT_PUBLIC_SUPPORT_EMAIL`. O fallback legado abaixo existe apenas para
 * compatibilidade retroativa caso `SUPER_ADMIN_EMAILS` ainda não esteja
 * definido no ambiente.
 */

const LEGACY_SUPER_ADMIN_FALLBACK = "carlos@conexaoagil.com.br";

export function getPlatformSuperAdminEmails(envValue: string | undefined = process.env.SUPER_ADMIN_EMAILS): string[] {
  const configured = (envValue ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (configured.length > 0) {
    return Array.from(new Set(configured));
  }

  return [LEGACY_SUPER_ADMIN_FALLBACK];
}

export function isPlatformSuperAdmin(
  email?: string | null,
  envValue: string | undefined = process.env.SUPER_ADMIN_EMAILS,
): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  return getPlatformSuperAdminEmails(envValue).includes(normalized);
}

export function getPlatformSupportEmail(
  envValue: string | undefined = process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
): string {
  return (envValue ?? "").trim();
}
