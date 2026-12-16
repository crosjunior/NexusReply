import type { ReactNode } from "react";
import { requireSession } from "@/lib/supabase/server";
import { CmsShell } from "@/components/cms-v2/CmsShell";

export default async function CmsLayout({ children }: { children: ReactNode }) {
  const { activeSlug } = await requireSession();
  return <CmsShell activeSlug={activeSlug}>{children}</CmsShell>;
}
