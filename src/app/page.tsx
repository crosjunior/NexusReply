import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getSessionContext();
  if (session?.user) {
    const slug = (session as { activeSlug?: string | null }).activeSlug;
    redirect(slug ? `/${slug}` : "/app");
  }
  redirect("/login");
}
