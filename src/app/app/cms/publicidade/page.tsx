"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Btn, Card, Empty, fmtDate, PageHeader, SiteChips, Spinner } from "@/components/cms-v2/ui";
import { cmsApi } from "@/lib/cms-v2/api-client";
import { useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { imgSrc, type Item } from "@/lib/cms-v2/types";

const POS: [string, string, string][] = [
  ["hero_carousel", "Carrossel de destaque (topo)", "Banner rotativo logo abaixo do topo da página."],
  ["directory_first", "Loja em evidência", "Primeiro card do diretório de lojas, com selo de patrocínio."],
  ["agenda_featured", "Evento da semana", "Destaque na agenda de eventos."],
  ["chatbot", "Dica no chatbot", "Sugestão patrocinada nas respostas do assistente."],
  ["banner", "Faixa entre seções", "Banner largo entre duas seções da página."],
];

const adState = (a: Item) => {
  const n = Date.now();
  if (a.status !== "published") return ["Rascunho", "warning"] as const;
  if (a.starts_at && Date.parse(a.starts_at) > n) return ["Agendado", "blue"] as const;
  if (a.ends_at && Date.parse(a.ends_at) < n) return ["Encerrado", "gray"] as const;
  return ["No ar", "success"] as const;
};

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function CmsAdsPage() {
  const { sites, current } = useMeta();
  const cmsHref = useCmsHref();
  const [ads, setAds] = useState<Item[] | null>(null);
  const [stats, setStats] = useState<any[]>([]);

  useEffect(() => {
    cmsApi
      .items("anuncios")
      .then(setAds)
      .catch(() => setAds([]));
    cmsApi
      .adStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  if (!ads) return <Spinner />;

  const filteredAds = current ? ads.filter((a) => a.sites.includes(current)) : ads;
  const filteredIds = new Set(filteredAds.map((a) => a.id));
  const filteredStats = current ? stats.filter((s) => filteredIds.has(s.item_id)) : stats;
  const newAdHref = current ? `/c/anuncios/novo?site=${encodeURIComponent(current)}` : "/c/anuncios/novo";

  const st = (id: string) =>
    filteredStats
      .filter((s) => s.item_id === id)
      .reduce((a, s) => ({ v: a.v + (Number(s.views) || 0), c: a.c + (Number(s.clicks) || 0) }), {
        v: 0,
        c: 0,
      });

  const live = filteredAds.filter((a) => adState(a)[0] === "No ar");
  const total = live.reduce((s, a) => s + (Number(a.data.valor) || 0), 0);
  const pend = filteredAds
    .filter((a) => a.data.pagamento === "Pendente")
    .reduce((s, a) => s + (Number(a.data.valor) || 0), 0);
  const totalClicks = filteredStats.reduce((s, r) => s + (Number(r.clicks) || 0), 0);

  return (
    <>
      <PageHeader
        title="Publicidade"
        desc="Espaços pagos de destaque para lojas, marcas e eventos. Cada anúncio tem posição, período, páginas onde aparece, valor contratado e métricas de visualização e clique."
        actions={<Btn to={newAdHref}>＋ Novo anúncio</Btn>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Anúncios no ar", live.length],
          ["Receita no ar", brl(total)],
          ["A receber", brl(pend)],
          ["Cliques (30 dias)", totalClicks],
        ].map(([l, v]) => (
          <div
            key={String(l)}
            className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]"
          >
            <p className="text-sm text-gray-500">{l}</p>
            <p className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">{v}</p>
          </div>
        ))}
      </div>

      <div className="space-y-6">
        {POS.map(([k, label, desc]) => {
          const l = filteredAds.filter((a) => a.data.posicao === k);
          return (
            <Card
              key={k}
              title={
                <>
                  {label}{" "}
                  <span className="ms-2 text-sm font-normal text-gray-500">{desc}</span>
                </>
              }
              actions={
                <Btn size="sm" variant="outline" to={newAdHref}>
                  ＋ Adicionar
                </Btn>
              }
            >
              {l.length === 0 ? (
                <Empty icon="🪧">Espaço disponível para venda.</Empty>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {l.map((a) => {
                    const [s, c] = adState(a);
                    const m = st(a.id);
                    return (
                      <Link
                        key={a.id}
                        href={cmsHref(`/c/anuncios/${a.id}`)}
                        className="overflow-hidden rounded-2xl border border-gray-200 transition hover:border-brand-300 dark:border-gray-800"
                      >
                        <div className="aspect-[16/7] bg-gray-100 dark:bg-gray-800">
                          {a.data.imagem && (
                            <img
                              src={imgSrc(a.data.imagem)}
                              alt=""
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          )}
                        </div>
                        <div className="space-y-2 p-4">
                          <div className="flex flex-wrap gap-1">
                            <Badge color={c}>{s}</Badge>
                            {a.data.pagamento && (
                              <Badge
                                color={
                                  a.data.pagamento === "Pago"
                                    ? "success"
                                    : a.data.pagamento === "Pendente"
                                      ? "error"
                                      : "gray"
                                }
                              >
                                {a.data.pagamento}
                              </Badge>
                            )}
                          </div>
                          <b className="block text-gray-800 dark:text-white/90">{a.title}</b>
                          <p className="text-xs text-gray-500">
                            {a.data.anunciante_nome || "Sem anunciante"} ·{" "}
                            {a.starts_at ? fmtDate(a.starts_at) : "início livre"} →{" "}
                            {a.ends_at ? fmtDate(a.ends_at) : "sem fim"}
                          </p>
                          <SiteChips sites={a.sites} all={sites} />
                          <p className="text-xs text-gray-500">
                            {m.v} visualizações · {m.c} cliques ·{" "}
                            {a.data.valor ? brl(Number(a.data.valor)) : "sem valor"}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
