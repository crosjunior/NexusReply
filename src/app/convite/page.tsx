import type { Metadata } from "next";
import { admin } from "@/lib/supabase/admin";
import { resolveTenantBySlug } from "@/lib/company/tenant";
import { verifyInviteTokenHash, type PendingInviteMetadata } from "@/lib/company/invite-email";
import { InviteConfirmClient } from "./InviteConfirmClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ empresa?: string }>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const tenant = sp.empresa ? await resolveTenantBySlug(sp.empresa) : null;
  const name = tenant?.portalTitle || tenant?.companyName || "NexusReply";
  return {
    title: `Confirmar cadastro · ${name}`,
  };
}

export default async function ConvitePage({
  searchParams,
}: {
  searchParams: Promise<{ uid?: string; token?: string; empresa?: string }>;
}) {
  const sp = await searchParams;
  const uid = sp.uid?.trim() || "";
  const token = sp.token?.trim() || "";
  const empresaParam = sp.empresa?.trim() || "";

  let status: "valid" | "invalid" | "expired" | "used" = "invalid";
  let email = "";
  let fullName = "";
  let jobTitle: string | null = null;
  let companySlug: string | null = empresaParam || null;
  let companyName = "";

  if (uid && token) {
    try {
      const db = admin();
      const { data: userRes } = await db.auth.admin.getUserById(uid);
      const user = userRes?.user;
      if (user) {
        const pending = (user.app_metadata as Record<string, unknown> | undefined)
          ?.pending_invite as PendingInviteMetadata | null | undefined;
        email = user.email || "";
        fullName = (user.user_metadata as Record<string, unknown> | undefined)?.full_name as string || email;

        if (!pending || !pending.token_hash) {
          status = "used";
        } else if (!verifyInviteTokenHash(token, pending.token_hash)) {
          status = "invalid";
        } else if (new Date(pending.expires_at).getTime() < Date.now()) {
          status = "expired";
        } else {
          status = "valid";
          jobTitle = pending.job_title ?? null;
          companySlug = pending.company_slug || companySlug;
          companyName = pending.company_name || companyName;
        }
      }
    } catch {
      status = "invalid";
    }
  }

  const tenant = companySlug ? await resolveTenantBySlug(companySlug) : null;
  const resolvedName = tenant?.companyName || companyName || "NexusReply";
  const loginHref = companySlug ? `/${companySlug}` : "/login";

  return (
    <InviteConfirmClient
      status={status}
      uid={uid}
      token={token}
      email={email}
      fullName={fullName}
      jobTitle={jobTitle}
      companyName={resolvedName}
      logoUrl={tenant?.logoUrl ?? null}
      primaryColor={tenant?.primaryColor ?? null}
      loginHref={loginHref}
    />
  );
}
