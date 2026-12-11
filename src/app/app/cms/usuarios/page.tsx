import { redirect } from "next/navigation";
import { Shield } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { CmsUsersPermissionsClient, type CmsMemberRow } from "@/components/cms/CmsUsersPermissionsClient";
import { admin } from "@/lib/supabase/admin";
import { getCmsSessionContext } from "@/lib/cms/permissions";
import type { CmsPapel } from "@/lib/cms/types";

export const dynamic = "force-dynamic";

export default async function CmsUsuariosPage() {
  const ctx = await getCmsSessionContext();
  if (ctx.cmsPapel !== "admin_geral") {
    redirect("/app/cms");
  }

  const db = admin();
  const [mRes, uRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("user_id, display_name, email, access_profile, cms_papel, empreendimentos_permitidos")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active")
      .order("display_name", { ascending: true }),
    db
      .from("empreendimentos")
      .select("id, nome")
      .eq("workspace_id", ctx.workspaceId)
      .order("ordem", { ascending: true })
      .order("nome", { ascending: true }),
  ]);

  let members: CmsMemberRow[] = [];
  if (mRes.error) {
    const fallback = await db
      .from("workspace_members")
      .select("user_id, display_name, email, access_profile")
      .eq("workspace_id", ctx.workspaceId);
    members = (fallback.data ?? []).map((m) => ({
      user_id: m.user_id as string,
      display_name: (m.display_name as string | null) ?? null,
      email: (m.email as string | null) ?? null,
      access_profile: (m.access_profile as string | null) ?? null,
      cms_papel: null,
      empreendimentos_permitidos: [],
    }));
  } else {
    members = (mRes.data ?? []).map((m) => ({
      user_id: m.user_id as string,
      display_name: (m.display_name as string | null) ?? null,
      email: (m.email as string | null) ?? null,
      access_profile: (m.access_profile as string | null) ?? null,
      cms_papel: (m.cms_papel as CmsPapel | null) ?? null,
      empreendimentos_permitidos: (m.empreendimentos_permitidos as string[]) ?? [],
    }));
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Shield}
        title="Usuários & Permissões do CMS"
        description="Defina quais membros podem administrar todas as unidades ou editar apenas empreendimentos específicos."
        breadcrumb={[{ label: "CMS & Landing Pages", href: "/app/cms" }, { label: "Permissões" }]}
      />
      <CmsUsersPermissionsClient
        members={members}
        units={(uRes.data ?? []) as Array<{ id: string; nome: string }>}
      />
    </div>
  );
}
