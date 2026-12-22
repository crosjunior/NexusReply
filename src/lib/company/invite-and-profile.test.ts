import { describe, expect, it } from "vitest";
import { formatCep, formatCpf, isValidCpf, sanitizeBioHtml } from "./profile-fields";
import {
  buildMemberInviteEmail,
  generateInviteToken,
  hashInviteToken,
  verifyInviteTokenHash,
} from "./invite-email";

describe("profile-fields helpers", () => {
  it("formats CPF and validates checksum correctly", () => {
    expect(formatCpf("12345678901")).toBe("123.456.789-01");
    expect(isValidCpf("")).toBe(true); // opcional
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("52998224725")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
  });

  it("formats CEP correctly", () => {
    expect(formatCep("11010000")).toBe("11010-000");
    expect(formatCep("1101")).toBe("1101");
  });

  it("sanitizes unsafe tags and event handlers from bio HTML", () => {
    const dirty = '<p style="font-family:Georgia" onclick="alert(1)">Olá <b>mundo</b><script>evil()</script><a href="javascript:alert(2)">link</a></p>';
    const clean = sanitizeBioHtml(dirty);
    expect(clean).toContain("<b>mundo</b>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onclick=");
    expect(clean).not.toContain("javascript:");
  });
});

describe("invite-email helpers", () => {
  it("generates and verifies SHA-256 invite tokens", () => {
    const { rawToken, tokenHash } = generateInviteToken();
    expect(tokenHash).toBe(hashInviteToken(rawToken));
    expect(verifyInviteTokenHash(rawToken, tokenHash)).toBe(true);
    expect(verifyInviteTokenHash("wrong-token", tokenHash)).toBe(false);
  });

  it("builds branded confirmation email with company login URL", () => {
    const email = buildMemberInviteEmail({
      recipientName: "Laila Pereira",
      recipientEmail: "laila.pereira@grupomendes.com.br",
      companyName: "Villamar Shopping",
      jobTitle: "Analista Comercial",
      accessProfile: "administrador",
      confirmUrl: "https://app.nexusia.work/convite?uid=1&token=abc&empresa=villamarshopping",
      loginUrl: "https://app.nexusia.work/villamarshopping",
    });
    expect(email.subject).toContain("Villamar Shopping");
    expect(email.html).toContain("Laila Pereira");
    expect(email.html).toContain("Analista Comercial");
    expect(email.html).toContain("Administrador");
    expect(email.html).toContain("https://app.nexusia.work/villamarshopping");
    expect(email.text).toContain("https://app.nexusia.work/convite?uid=1&token=abc&empresa=villamarshopping");
  });
});
