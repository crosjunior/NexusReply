import type { MetadataRoute } from "next";
import { admin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://localhost:3000").replace(/\/+$/, "");
  const entries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];

  try {
    const db = admin();
    const { data, error } = await db
      .from("institutional_landings")
      .select("slug, updated_at")
      .eq("is_published", true)
      .limit(500);

    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const slug = typeof row.slug === "string" ? row.slug.trim() : "";
        if (!slug) continue;
        entries.push({
          url: `${baseUrl}/site/${encodeURIComponent(slug)}`,
          lastModified: row.updated_at ? new Date(String(row.updated_at)) : new Date(),
          changeFrequency: "weekly",
          priority: 0.9,
        });
      }
    }
  } catch {
    // Pré-migration 0039 ou ambiente sem banco: mantém sitemap mínimo válido
  }

  return entries;
}
