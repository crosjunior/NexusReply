import "server-only";
import { cookies } from "next/headers";
import { admin } from "@/lib/supabase/admin";
import {
  MERCHANT_SESSION_COOKIE,
  verifyMerchantSessionToken,
  type MerchantSession,
} from "./merchant-crypto";

export {
  MERCHANT_SESSION_COOKIE,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantSessionToken,
  hashMerchantPassword,
  verifyMerchantPassword,
  verifyMerchantSessionToken,
  type MerchantSession,
} from "./merchant-crypto";

export async function getActiveMerchantSession(): Promise<MerchantSession | null> {
  try {
    const store = await cookies();
    const raw = store.get(MERCHANT_SESSION_COOKIE)?.value;
    const session = verifyMerchantSessionToken(raw);
    if (!session) return null;

    // Confirma no banco que a conta do lojista continua ativa
    const { data, error } = await admin()
      .from("cms_store_merchants")
      .select("id, store_item_id, site_slug, email, name, active")
      .eq("id", session.merchantId)
      .maybeSingle();

    if (error || !data || !data.active) return null;
    return {
      ...session,
      storeItemId: String(data.store_item_id),
      siteSlug: String(data.site_slug || session.siteSlug || ""),
      email: String(data.email),
      name: data.name ? String(data.name) : null,
    };
  } catch {
    return null;
  }
}
