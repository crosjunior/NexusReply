import "server-only";
import { admin } from "@/lib/supabase/admin";
import { TtlCache } from "@/lib/cache/server-ttl";

export interface PlatformBrandConfig {
  appName: string;
  logoUrl: string | null;
}

const DEFAULT_PLATFORM_BRAND: PlatformBrandConfig = {
  appName: "NexusCRM",
  logoUrl: null,
};

const platformBrandCache = new TtlCache<PlatformBrandConfig>(10);
const CACHE_KEY = "platform_brand";

export function invalidatePlatformBrandCache() {
  platformBrandCache.delete(CACHE_KEY);
}

export async function getPlatformBrandConfig(): Promise<PlatformBrandConfig> {
  const cached = platformBrandCache.get(CACHE_KEY);
  if (cached) return cached;

  try {
    const { data, error } = await admin()
      .from("platform_settings")
      .select("value")
      .eq("key", "branding")
      .maybeSingle();

    if (!error && data?.value) {
      const val = data.value as { app_name?: string; logo_url?: string | null };
      const rawName = val.app_name?.trim() || "";
      const resolved: PlatformBrandConfig = {
        appName:
          !rawName || rawName.toLowerCase() === "nexusreply"
            ? DEFAULT_PLATFORM_BRAND.appName
            : rawName,
        logoUrl: val.logo_url?.trim() || null,
      };
      platformBrandCache.set(CACHE_KEY, resolved, 60_000);
      return resolved;
    }
  } catch {
    // Fallback silencioso se a migration 0029 ainda não foi aplicada
  }

  return DEFAULT_PLATFORM_BRAND;
}

export const getPlatformBrand = getPlatformBrandConfig;
