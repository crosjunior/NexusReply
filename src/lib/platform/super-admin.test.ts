import { describe, expect, it } from "vitest";
import {
  getPlatformSuperAdminEmails,
  getPlatformSupportEmail,
  isPlatformSuperAdmin,
} from "./super-admin";

describe("platform super-admin helpers", () => {
  it("usa SUPER_ADMIN_EMAILS separados por vírgula com normalização", () => {
    const env = " Admin@Empresa.com , ops@empresa.com, ,ADMIN@empresa.com ";
    expect(getPlatformSuperAdminEmails(env)).toEqual(["admin@empresa.com", "ops@empresa.com"]);
    expect(isPlatformSuperAdmin("ADMIN@EMPRESA.COM", env)).toBe(true);
    expect(isPlatformSuperAdmin("ops@empresa.com", env)).toBe(true);
    expect(isPlatformSuperAdmin("outro@empresa.com", env)).toBe(false);
    expect(isPlatformSuperAdmin("", env)).toBe(false);
    expect(isPlatformSuperAdmin(null, env)).toBe(false);
    expect(isPlatformSuperAdmin(undefined, env)).toBe(false);
  });

  it("mantém fallback centralizado único quando SUPER_ADMIN_EMAILS está ausente ou vazio", () => {
    const fallbackList = getPlatformSuperAdminEmails(undefined);
    expect(fallbackList.length).toBe(1);
    expect(isPlatformSuperAdmin(fallbackList[0], undefined)).toBe(true);
    expect(isPlatformSuperAdmin(fallbackList[0], "   ")).toBe(true);
    expect(isPlatformSuperAdmin("usuario@cliente.com", undefined)).toBe(false);
  });

  it("lê NEXT_PUBLIC_SUPPORT_EMAIL sem hardcode", () => {
    expect(getPlatformSupportEmail(" suporte@plataforma.com.br ")).toBe("suporte@plataforma.com.br");
    expect(getPlatformSupportEmail("")).toBe("");
    expect(getPlatformSupportEmail(undefined)).toBe("");
  });
});
