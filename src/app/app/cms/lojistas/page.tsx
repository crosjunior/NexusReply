"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import { BrandLogoThumb } from "@/components/cms-v2/BrandLogoThumb";
import {
  Badge,
  Btn,
  Card,
  cn,
  Empty,
  fmtDateTime,
  inputCls,
  Label,
  Modal,
  PageHeader,
  Spinner,
  Toggle,
} from "@/components/cms-v2/ui";
import StoreLandingEditor, {
  type StoreEditorSavePayload,
} from "@/components/portal/StoreLandingEditor";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import type { Item, Status } from "@/lib/cms-v2/types";
import {
  MAX_STORE_OFFERS,
  parseStoreLpActive,
  sanitizeStoreOffers,
  slugifyStoreName,
} from "@/lib/portal/store-lp";

interface MerchantAccount {
  id: string;
  store_item_id: string;
  site_slug: string;
  email: string;
  name: string | null;
  active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function StoreLpsAdminInner() {
  const askConfirm = useConfirm();
  const sp = useSearchParams();
  const router = useRouter();
  const cmsHref = useCmsHref();
  const { sites, current, loaded, canWrite } = useMeta();

  const [stores, setStores] = useState<Item[] | null>(null);
  const [merchants, setMerchants] = useState<MerchantAccount[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive">("");
  const [lpFilter, setLpFilter] = useState<"" | "on" | "off">("");
  const [accessFilter, setAccessFilter] = useState<"" | "with" | "without">("");

  const [editingStoreId, setEditingStoreId] = useState<string | null>(sp.get("store"));
  const [accessModalStore, setAccessModalStore] = useState<Item | null>(null);
  const [accessEmail, setAccessEmail] = useState("");
  const [accessName, setAccessName] = useState("");
  const [accessPassword, setAccessPassword] = useState("");
  const [accessActive, setAccessActive] = useState(true);
  const [accessBusy, setAccessBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [itemsRes, merchRes] = await Promise.all([
        cmsApi.items("lojas"),
        fetch("/api/cms/store-merchants").then((r) => r.json()),
      ]);
      setStores(itemsRes);
      if (merchRes && Array.isArray(merchRes.merchants)) {
        setMerchants(merchRes.merchants);
        setMigrationPending(Boolean(merchRes.migrationPending));
      }
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Falha ao carregar lojas.", "error");
      setStores([]);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const qStore = sp.get("store");
    if (qStore) setEditingStoreId(qStore);
  }, [sp]);

  const merchantByStoreId = useMemo(() => {
    const map = new Map<string, MerchantAccount>();
    for (const m of merchants) {
      if (!map.has(m.store_item_id)) map.set(m.store_item_id, m);
    }
    return map;
  }, [merchants]);

  const siteStores = useMemo(() => {
    if (!stores) return [];
    if (!current) return stores;
    return stores.filter((s) => s.sites.includes(current));
  }, [stores, current]);

  const filtered = useMemo(() => {
    const q = search
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return siteStores.filter((st) => {
      const isStoreActive = st.status === "published";
      const isLpOn = parseStoreLpActive(st.data);
      const merch = merchantByStoreId.get(st.id);

      if (statusFilter === "active" && !isStoreActive) return false;
      if (statusFilter === "inactive" && isStoreActive) return false;
      if (lpFilter === "on" && !isLpOn) return false;
      if (lpFilter === "off" && isLpOn) return false;
      if (accessFilter === "with" && !merch) return false;
      if (accessFilter === "without" && merch) return false;

      if (q) {
        const hay = `${st.title} ${st.data?.slug || ""} ${st.data?.piso || ""} ${st.data?.numero || ""} ${merch?.email || ""}`
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [siteStores, search, statusFilter, lpFilter, accessFilter, merchantByStoreId]);

  const stats = useMemo(() => {
    let activeStores = 0;
    let activeLps = 0;
    let withAccess = 0;
    for (const s of siteStores) {
      if (s.status === "published") activeStores += 1;
      if (parseStoreLpActive(s.data)) activeLps += 1;
      if (merchantByStoreId.has(s.id)) withAccess += 1;
    }
    return { total: siteStores.length, activeStores, activeLps, withAccess };
  }, [siteStores, merchantByStoreId]);

  const editingStore = useMemo(
    () => (editingStoreId && stores ? stores.find((s) => s.id === editingStoreId) || null : null),
    [editingStoreId, stores],
  );

  const resolveStoreSite = (st: Item) => {
    const slug =
      (current && st.sites.includes(current) ? current : st.sites[0]) || current || sites[0]?.slug || "";
    const siteObj = sites.find((s) => s.slug === slug);
    return { slug, name: siteObj?.name || slug || "Sem empreendimento" };
  };

  const quickToggleStoreStatus = async (st: Item) => {
    if (!canWrite) return;
    const nextStatus: Status = st.status === "published" ? "draft" : "published";
    setStores((prev) =>
      prev ? prev.map((x) => (x.id === st.id ? { ...x, status: nextStatus } : x)) : prev,
    );
    try {
      await cmsApi.saveItem({
        id: st.id,
        collection: st.collection,
        title: st.title,
        sites: st.sites,
        status: nextStatus,
      });
      toast(
        nextStatus === "published"
          ? `Loja "${st.title}" ativada no site.`
          : `Loja "${st.title}" desativada no site.`,
      );
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Erro ao atualizar status da loja.", "error");
      loadAll();
    }
  };

  const quickToggleLpActive = async (st: Item) => {
    if (!canWrite) return;
    const nextVal = !parseStoreLpActive(st.data);
    const nextData = { ...(st.data || {}), lp_ativa: nextVal };
    setStores((prev) =>
      prev ? prev.map((x) => (x.id === st.id ? { ...x, data: nextData } : x)) : prev,
    );
    try {
      const saved = await cmsApi.saveItem({
        id: st.id,
        collection: st.collection,
        title: st.title,
        sites: st.sites,
        data: nextData,
      });
      setStores((prev) => (prev ? prev.map((x) => (x.id === st.id ? saved : x)) : prev));
      toast(
        nextVal
          ? `Landing Page de "${st.title}" ativada (card agora é clicável).`
          : `Landing Page de "${st.title}" desativada (card sem clique).`,
      );
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Erro ao alternar Landing Page.", "error");
      loadAll();
    }
  };

  const openAccessModal = (st: Item) => {
    const existing = merchantByStoreId.get(st.id);
    setAccessModalStore(st);
    setAccessEmail(existing?.email || String(st.data?.email || ""));
    setAccessName(existing?.name || st.title);
    setAccessPassword("");
    setAccessActive(existing ? existing.active : true);
  };

  const saveMerchantAccess = async () => {
    if (!accessModalStore) return;
    const existing = merchantByStoreId.get(accessModalStore.id);
    if (!accessEmail.trim()) {
      toast("Informe o e-mail do lojista.", "error");
      return;
    }
    if (!existing && accessPassword.length < 6) {
      toast("Defina uma senha com no mínimo 6 caracteres.", "error");
      return;
    }
    setAccessBusy(true);
    try {
      const { slug: siteSlug } = resolveStoreSite(accessModalStore);
      const res = await fetch("/api/cms/store-merchants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: existing?.id,
          store_item_id: accessModalStore.id,
          site_slug: siteSlug,
          email: accessEmail.trim().toLowerCase(),
          name: accessName.trim() || accessModalStore.title,
          password: accessPassword || undefined,
          active: accessActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Erro HTTP ${res.status}`);
      toast(existing ? "Acesso do lojista atualizado!" : "Acesso do lojista criado com sucesso!");
      setAccessModalStore(null);
      await loadAll();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Erro ao salvar acesso.", "error");
    } finally {
      setAccessBusy(false);
    }
  };

  const removeMerchantAccess = async () => {
    if (!accessModalStore) return;
    const existing = merchantByStoreId.get(accessModalStore.id);
    if (!existing) return;
    const ok = await askConfirm({
      title: "Remover acesso do lojista",
      description: `Remover o login (${existing.email}) de "${accessModalStore.title}"? O lojista perderá acesso imediato ao portal.`,
      confirmLabel: "Remover acesso",
      danger: true,
    });
    if (!ok) return;
    setAccessBusy(true);
    try {
      const res = await fetch("/api/cms/store-merchants", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: existing.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Erro HTTP ${res.status}`);
      toast("Acesso do lojista removido.");
      setAccessModalStore(null);
      await loadAll();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Erro ao remover acesso.", "error");
    } finally {
      setAccessBusy(false);
    }
  };

  const copyPortalUrl = () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/lojista` : "/lojista";
    navigator.clipboard
      ?.writeText(url)
      .then(() => toast("Link do Portal do Lojista copiado!"))
      .catch(() => toast("Link: " + url));
  };

  if (!loaded || !stores) return <Spinner />;

  // Modo editor completo da Landing Page da loja selecionada
  if (editingStore) {
    const { slug: stSiteSlug, name: stSiteName } = resolveStoreSite(editingStore);
    return (
      <>
        <PageHeader
          crumbs={[
            { label: "Landing Pages de Lojistas", to: "/lojistas" },
            { label: editingStore.title },
          ]}
          title={`🏪 ${editingStore.title}`}
          desc="Edite o banner, logo, descrição, localização, contatos, redes sociais e até 8 cards de ofertas/cupons (1080×1080)."
          actions={
            <Btn size="sm" variant="outline" onClick={() => openAccessModal(editingStore)}>
              🔐 Acesso do Lojista
            </Btn>
          }
        />

        <StoreLandingEditor
          mode="admin"
          store={editingStore}
          siteSlug={stSiteSlug}
          siteName={stSiteName}
          uploadImage={(file) => cmsApi.upload(file, "lojas")}
          onNotice={(msg, type) => toast(msg, type === "error" ? "error" : "ok")}
          onBack={() => {
            setEditingStoreId(null);
            router.replace(cmsHref("/lojistas"), { scroll: false });
          }}
          onSave={async (payload: StoreEditorSavePayload) => {
            const saved = await cmsApi.saveItem({
              id: editingStore.id,
              collection: "lojas",
              title: payload.title,
              status: payload.status ?? editingStore.status,
              sites: editingStore.sites,
              categories: editingStore.categories,
              featured: editingStore.featured,
              sort: editingStore.sort,
              data: payload.data,
            });
            setStores((prev) => (prev ? prev.map((x) => (x.id === saved.id ? saved : x)) : prev));
            return saved;
          }}
        />

        {/* Modal de acesso também disponível durante edição */}
        <MerchantAccessModal
          store={accessModalStore}
          existing={accessModalStore ? merchantByStoreId.get(accessModalStore.id) || null : null}
          email={accessEmail}
          name={accessName}
          password={accessPassword}
          active={accessActive}
          busy={accessBusy}
          onEmailChange={setAccessEmail}
          onNameChange={setAccessName}
          onPasswordChange={setAccessPassword}
          onActiveChange={setAccessActive}
          onSave={saveMerchantAccess}
          onDelete={removeMerchantAccess}
          onClose={() => setAccessModalStore(null)}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Diretório & Lojistas" }, { label: "Landing Pages de Lojistas" }]}
        title="🏪 Landing Pages de Lojistas"
        desc="Gerencie a visibilidade das lojas no site, ative ou desative landing pages individuais e libere acesso exclusivo por e-mail e senha para cada lojista."
        actions={
          <>
            <Btn variant="outline" onClick={copyPortalUrl}>
              📋 Copiar link do Portal do Lojista
            </Btn>
            <a
              href="/lojista"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
            >
              Abrir Portal /lojista ↗
            </a>
            <Btn
              onClick={() =>
                router.push(
                  cmsHref(`/c/lojas/novo${current ? `?site=${encodeURIComponent(current)}` : ""}`),
                )
              }
            >
              ＋ Nova loja
            </Btn>
          </>
        }
      />

      {migrationPending && (
        <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>Atenção:</strong> A tabela <code>cms_store_merchants</code> ainda não foi criada no Supabase. Aplique a migration{" "}
          <code>0063_store_landing_pages_and_merchant_portal.sql</code> para habilitar o cadastro de login por e-mail e senha para lojistas.
        </div>
      )}

      {/* KPIs */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-medium text-gray-500">Total de lojas</p>
          <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">{stats.total}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-gray-500">Ativas no site</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{stats.activeStores}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-gray-500">Landing Pages ativas</p>
          <p className="mt-1 text-2xl font-bold text-brand-600">{stats.activeLps}</p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-gray-500">Lojistas com acesso</p>
          <p className="mt-1 text-2xl font-bold text-sky-600">{stats.withAccess}</p>
        </Card>
      </div>

      {/* Filtros + Tabela */}
      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <input
            type="search"
            className={inputCls}
            placeholder="Buscar loja, slug, piso ou e-mail do lojista…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className={inputCls}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | "active" | "inactive")}
          >
            <option value="">Visibilidade: Todas</option>
            <option value="active">Somente lojas ativas no site</option>
            <option value="inactive">Somente lojas inativas (ocultas)</option>
          </select>
          <select
            className={inputCls}
            value={lpFilter}
            onChange={(e) => setLpFilter(e.target.value as "" | "on" | "off")}
          >
            <option value="">Landing Page: Todas</option>
            <option value="on">LP Ativa (clicável)</option>
            <option value="off">LP Desativada (sem clique)</option>
          </select>
          <select
            className={inputCls}
            value={accessFilter}
            onChange={(e) => setAccessFilter(e.target.value as "" | "with" | "without")}
          >
            <option value="">Acesso Lojista: Todos</option>
            <option value="with">Com login cadastrado</option>
            <option value="without">Sem login cadastrado</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <Empty icon="🏪">Nenhuma loja encontrada com os filtros selecionados.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 dark:border-gray-800">
                  <th className="py-3 text-start font-medium">Loja &amp; Link</th>
                  <th className="py-3 text-start font-medium">Status no Site</th>
                  <th className="py-3 text-start font-medium">Landing Page</th>
                  <th className="py-3 text-start font-medium">Ofertas</th>
                  <th className="py-3 text-start font-medium">Acesso do Lojista</th>
                  <th className="py-3 text-end font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((st) => {
                  const isActiveStore = st.status === "published";
                  const isLpOn = parseStoreLpActive(st.data);
                  const { slug: stSiteSlug } = resolveStoreSite(st);
                  const storeSlug =
                    typeof st.data?.slug === "string" && st.data.slug.trim()
                      ? st.data.slug.trim()
                      : slugifyStoreName(st.title);
                  const lpUrl = `/lp/${encodeURIComponent(stSiteSlug)}/lojas/${encodeURIComponent(storeSlug)}`;
                  const offersCount = sanitizeStoreOffers(st.data?.ofertas).length;
                  const merch = merchantByStoreId.get(st.id);

                  return (
                    <tr
                      key={st.id}
                      className="border-b border-gray-100 align-middle last:border-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/[0.02]"
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-3">
                          <BrandLogoThumb item={st} siteSlug={stSiteSlug} fallback="🏬" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-900 dark:text-white">
                              {st.title}
                            </p>
                            <p className="truncate text-xs text-gray-500">
                              {[st.data?.piso, st.data?.numero].filter(Boolean).join(" · ") || "Sem piso/número"}
                            </p>
                            <code className="text-[11px] text-gray-400">{lpUrl}</code>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          disabled={!canWrite}
                          onClick={() => quickToggleStoreStatus(st)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition",
                            isActiveStore
                              ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-400",
                          )}
                          title="Clique para ativar ou desativar a exibição desta loja no site"
                        >
                          <span
                            className={cn(
                              "h-2 w-2 rounded-full",
                              isActiveStore ? "bg-emerald-500" : "bg-gray-400",
                            )}
                          />
                          {isActiveStore ? "Ativa" : "Inativa"}
                        </button>
                      </td>

                      <td className="py-3 pr-3">
                        <Toggle
                          checked={isLpOn}
                          onChange={() => quickToggleLpActive(st)}
                          label={isLpOn ? "LP Ativa" : "Desativada"}
                        />
                      </td>

                      <td className="py-3 pr-3">
                        <Badge color={offersCount > 0 ? "blue" : "gray"}>
                          {offersCount}/{MAX_STORE_OFFERS}
                        </Badge>
                      </td>

                      <td className="py-3 pr-3">
                        {merch ? (
                          <div className="text-xs">
                            <p className="font-medium text-gray-800 dark:text-gray-200">
                              {merch.email}
                            </p>
                            <p className="text-[11px] text-gray-400">
                              {merch.active ? "Ativo" : "Bloqueado"}
                              {merch.last_login_at ? ` · último login ${fmtDateTime(merch.last_login_at)}` : ""}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">Sem acesso</span>
                        )}
                      </td>

                      <td className="py-3 text-end">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Btn
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setEditingStoreId(st.id);
                              router.replace(cmsHref(`/lojistas?store=${encodeURIComponent(st.id)}`), {
                                scroll: false,
                              });
                            }}
                          >
                            Editar LP
                          </Btn>
                          <Btn size="sm" variant="outline" onClick={() => openAccessModal(st)}>
                            {merch ? "🔐 Login" : "＋ Criar login"}
                          </Btn>
                          <a
                            href={isLpOn ? lpUrl : `${lpUrl}?preview=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center rounded-lg border border-gray-200 px-2.5 text-xs font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300"
                            title={isLpOn ? "Abrir Landing Page pública" : "Pré-visualizar Landing Page"}
                          >
                            ↗
                          </a>
                          <Link
                            href={cmsHref(`/c/lojas/${st.id}`)}
                            className="inline-flex h-8 items-center rounded-lg px-2 text-xs text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                            title="Abrir cadastro completo no CMS"
                          >
                            ⚙️
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <MerchantAccessModal
        store={accessModalStore}
        existing={accessModalStore ? merchantByStoreId.get(accessModalStore.id) || null : null}
        email={accessEmail}
        name={accessName}
        password={accessPassword}
        active={accessActive}
        busy={accessBusy}
        onEmailChange={setAccessEmail}
        onNameChange={setAccessName}
        onPasswordChange={setAccessPassword}
        onActiveChange={setAccessActive}
        onSave={saveMerchantAccess}
        onDelete={removeMerchantAccess}
        onClose={() => setAccessModalStore(null)}
      />
    </>
  );
}

function MerchantAccessModal({
  store,
  existing,
  email,
  name,
  password,
  active,
  busy,
  onEmailChange,
  onNameChange,
  onPasswordChange,
  onActiveChange,
  onSave,
  onDelete,
  onClose,
}: {
  store: Item | null;
  existing: MerchantAccount | null;
  email: string;
  name: string;
  password: string;
  active: boolean;
  busy: boolean;
  onEmailChange: (v: string) => void;
  onNameChange: (v: string) => void;
  onPasswordChange: (v: string) => void;
  onActiveChange: (v: boolean) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={Boolean(store)}
      onClose={onClose}
      title={store ? `🔐 Acesso do Lojista — ${store.title}` : "Acesso do Lojista"}
    >
      <div className="space-y-4">
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Com este e-mail e senha, o lojista acessa exclusivamente o portal <code>/lojista</code> para gerenciar a landing page, ofertas e ativação da própria loja.
        </p>

        <div>
          <Label htmlFor="ma-name">Nome do responsável / loja</Label>
          <input
            id="ma-name"
            className={inputCls}
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Ex.: Gerente Loja X"
          />
        </div>

        <div>
          <Label htmlFor="ma-email" hint="*">
            E-mail de acesso
          </Label>
          <input
            id="ma-email"
            type="email"
            className={inputCls}
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="lojista@empresa.com.br"
          />
        </div>

        <div>
          <Label htmlFor="ma-pass" hint={existing ? "deixe vazio para manter a atual" : "mín. 6 caracteres"}>
            {existing ? "Nova senha (opcional)" : "Senha inicial *"}
          </Label>
          <input
            id="ma-pass"
            type="password"
            className={inputCls}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder={existing ? "••••••••" : "Defina uma senha segura"}
            autoComplete="new-password"
          />
        </div>

        <Toggle
          checked={active}
          onChange={onActiveChange}
          label={active ? "Acesso ativo" : "Acesso bloqueado"}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
          <div>
            {existing && (
              <Btn size="sm" variant="danger" onClick={onDelete} disabled={busy}>
                Remover acesso
              </Btn>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Btn variant="outline" onClick={onClose} disabled={busy}>
              Cancelar
            </Btn>
            <Btn onClick={onSave} disabled={busy}>
              {busy ? "Salvando…" : existing ? "Atualizar acesso" : "Criar acesso"}
            </Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function CmsStoreLandingPagesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <StoreLpsAdminInner />
    </Suspense>
  );
}
