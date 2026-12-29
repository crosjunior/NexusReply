import { sanitizeBioHtml } from "@/lib/company/profile-fields";

export interface PublicExecutiveCard {
  full_name: string;
  job_title: string | null;
  department: string | null;
  avatar_url: string | null;
  bio_html: string | null;
  phone: string | null;
  email: string | null;
  consent_public: boolean;
}

/**
 * Monta os dados públicos seguros do executivo respeitando o consentimento LGPD
 * (`public_profile_consent`). Sem consentimento, expõe apenas nome, cargo e departamento.
 */
export function buildPublicExecutiveCard(input: {
  fullName: string;
  jobTitle?: string | null;
  department?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  phone?: string | null;
  email?: string | null;
  publicProfileConsent?: boolean | null;
}): PublicExecutiveCard {
  const consented = input.publicProfileConsent === true;
  return {
    full_name: input.fullName,
    job_title: input.jobTitle ?? null,
    department: input.department ?? null,
    avatar_url: consented ? (input.avatarUrl ?? null) : null,
    bio_html: consented && input.bio ? sanitizeBioHtml(input.bio) || null : null,
    phone: consented ? (input.phone ?? null) : null,
    email: consented ? (input.email ?? null) : null,
    consent_public: consented,
  };
}
