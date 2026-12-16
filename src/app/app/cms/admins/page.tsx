"use client";

import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { Badge, Card, cn, Empty, fmtDateTime, inputCls, PageHeader, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast } from "@/lib/cms-v2/store";
import type { AppUser, CmsRole } from "@/lib/cms-v2/types";

type Filter = "acesso" | "owner" | "editor";
const ROLE_LABEL: Record<CmsRole, string> = { owner: "Admin", editor: "Editor" };
const FILTERS: [Filter, string][] = [
  ["acesso", "Todos"],
  ["owner", "Admins"],
  ["editor", "Editores"],
];

export default function CmsAdminsPage() {
  const askConfirm = useConfirm();
  const [myEmail, setMyEmail] = useState("");
  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [admins, setAdmins] = useState<{ email: string; name: string | null; role: CmsRole }[] | null>(
    null,
  );
  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("acesso");
  const [busy, setBusy] = useState("");
  const [nf, setNf] = useState<{ email: string; role: CmsRole }>({ email: "", role: "editor" });

  const load = async () => {
    try {
      const data = await cmsApi.adminsData();
      setAdmins(data.admins);
      setUsers(data.users);
      setIsOwner(data.isOwner);
      setMyEmail((data.me || "").toLowerCase());
    } catch (e: any) {
      toast(e?.message || String(e), "error");
      setAdmins([]);
      setUsers([]);
      setIsOwner(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const owners = users?.filter((u) => u.role === "owner").length ?? 0;
  const counts = useMemo(
    () => ({
      acesso: users?.length ?? 0,
      owner: owners,
      editor: users?.filter((u) => u.role === "editor").length ?? 0,
    }),
    [users, owners],
  );

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (users ?? []).filter(
      (u) =>
        (filter === "acesso" || u.role === filter) &&
        (!t || u.email.toLowerCase().includes(t) || (u.name ?? "").toLowerCase().includes(t)),
    );
  }, [users, q, filter]);

  const change = async (u: AppUser, role: CmsRole | null) => {
    if (role === u.role) return;
    const label = role ? ROLE_LABEL[role] : "Sem acesso";
    if (
      !role &&
      !(await askConfirm({
        title: "Remover acesso ao CMS",
        description: `Remover o acesso de ${u.email} ao CMS?`,
        confirmLabel: "Remover acesso",
        danger: true,
      }))
    )
      return;
    setBusy(u.email);
    try {
      await cmsApi.setRole(u.email, role, u.name ?? undefined);
      setUsers(
        (l) =>
          l &&
          (role
            ? l.map((x) => (x.email === u.email ? { ...x, role } : x))
            : l.filter((x) => x.email !== u.email)),
      );
      toast(`${u.name || u.email}: ${label}`);
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy("");
    }
  };

  const add = async () => {
    const email = nf.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Informe um e-mail válido.", "error");
    if (users?.some((u) => u.email.toLowerCase() === email)) {
      return toast("Este usuário já tem acesso. Altere o perfil na lista.", "error");
    }
    setBusy("novo");
    try {
      await cmsApi.setRole(email, nf.role);
      toast(`Acesso liberado: ${ROLE_LABEL[nf.role]}`);
      setNf({ email: "", role: "editor" });
      await load();
    } catch (e: any) {
      toast(e?.message || String(e), "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <PageHeader
        title="Administradores"
        desc="Pessoas com acesso ao CMS. Admin edita conteúdo e gerencia acessos; Editor só edita conteúdo. Para incluir alguém, informe o e-mail de uma conta já cadastrada na aplicação."
      />

      {isOwner === null ? (
        <Spinner />
      ) : !isOwner ? (
        <Card title="Pessoas com acesso">
          <p className="mb-4 text-sm text-gray-500">Somente um Admin pode alterar perfis.</p>
          {!admins?.length ? (
            <Empty>Ninguém listado.</Empty>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {admins.map((a) => (
                <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="min-w-0">
                    <b className="block truncate text-sm text-gray-800 dark:text-white/90">
                      {a.name || a.email}
                    </b>
                    <span className="text-xs break-all text-gray-500">{a.email}</span>
                  </span>
                  <Badge color={a.role === "owner" ? "brand" : "gray"}>{ROLE_LABEL[a.role]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <input
                type="search"
                className={inputCls + " sm:max-w-80"}
                placeholder="Buscar por nome ou e-mail"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Buscar usuário"
              />
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar por perfil">
                {FILTERS.map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={filter === k}
                    onClick={() => setFilter(k)}
                    className={cn(
                      "cursor-pointer rounded-full border px-3 py-1.5 text-sm transition",
                      filter === k
                        ? "border-brand-500 bg-brand-500 text-white"
                        : "border-gray-300 text-gray-600 hover:border-brand-300 dark:border-gray-700 dark:text-gray-400",
                    )}
                  >
                    {l} <span className="opacity-70">{counts[k]}</span>
                  </button>
                ))}
              </div>
            </div>

            {!users ? (
              <Spinner />
            ) : !shown.length ? (
              <Empty icon="👤">Nenhum usuário encontrado.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-start text-xs text-gray-500 dark:border-gray-800">
                      <th className="py-2 pe-3 text-start font-medium">Usuário</th>
                      <th className="py-2 pe-3 text-start font-medium">Último acesso</th>
                      <th className="py-2 text-start font-medium">Perfil no CMS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((u) => {
                      const me = u.email.toLowerCase() === myEmail;
                      const locked = me || (u.role === "owner" && owners <= 1);
                      return (
                        <tr
                          key={u.email}
                          className="border-b border-gray-100 last:border-0 dark:border-gray-800"
                        >
                          <td className="py-3 pe-3">
                            <b className="block text-gray-800 dark:text-white/90">
                              {u.name || u.email.split("@")[0]}
                              {me && (
                                <span className="ms-2 text-xs font-normal text-gray-500">
                                  (você)
                                </span>
                              )}
                            </b>
                            <span className="text-xs break-all text-gray-500">{u.email}</span>
                            {!u.id ? (
                              <span className="ms-2">
                                <Badge color="error">conta não encontrada</Badge>
                              </span>
                            ) : (
                              !u.confirmed && (
                                <span className="ms-2">
                                  <Badge color="warning">e-mail não confirmado</Badge>
                                </span>
                              )
                            )}
                          </td>
                          <td className="py-3 pe-3 text-gray-500">
                            {u.last_sign_in_at ? fmtDateTime(u.last_sign_in_at) : "Nunca entrou"}
                          </td>
                          <td className="py-3">
                            <select
                              className={inputCls + " max-w-44"}
                              value={u.role ?? ""}
                              disabled={locked || busy === u.email}
                              onChange={(e) => change(u, (e.target.value || null) as CmsRole | null)}
                              aria-label={`Perfil de ${u.email}`}
                              title={
                                me
                                  ? "Você não pode alterar o seu próprio perfil"
                                  : locked
                                    ? "O CMS precisa ter pelo menos um Admin"
                                    : undefined
                              }
                            >
                              <option value="owner">Admin</option>
                              <option value="editor">Editor</option>
                              <option value="">Remover acesso</option>
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Dar acesso">
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="ne"
                  className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400"
                >
                  E-mail da conta
                </label>
                <input
                  id="ne"
                  type="email"
                  className={inputCls}
                  value={nf.email}
                  autoComplete="off"
                  onChange={(e) => setNf({ ...nf, email: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && add()}
                />
                <p className="mt-1.5 text-xs text-gray-500">
                  A conta precisa existir na aplicação (Usuários do NexusReply / Supabase Auth).
                </p>
              </div>
              <div>
                <label
                  htmlFor="nr"
                  className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-400"
                >
                  Perfil
                </label>
                <select
                  id="nr"
                  className={inputCls}
                  value={nf.role}
                  onChange={(e) => setNf({ ...nf, role: e.target.value as CmsRole })}
                >
                  <option value="editor">Editor</option>
                  <option value="owner">Admin</option>
                </select>
              </div>
              <button
                type="button"
                onClick={add}
                disabled={busy === "novo"}
                className="w-full cursor-pointer rounded-lg bg-brand-500 px-4 py-3 text-sm font-medium text-white transition hover:bg-brand-600 disabled:opacity-60"
              >
                {busy === "novo" ? "Liberando…" : "Liberar acesso"}
              </button>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
