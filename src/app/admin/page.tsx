import { redirect } from "next/navigation";
import { requireSession } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminRedirectPage() {
  await requireSession();
  redirect("/app/cms");
}
