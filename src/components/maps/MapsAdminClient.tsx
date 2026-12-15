"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/context/ConfirmContext";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  History,
  KeyRound,
  Layers,
  Link2,
  Pencil,
  Plus,
  Store,
  Trash2,
  Upload,
  Webhook,
  X,
} from "lucide-react";
import {
  confirmMapUnitsImportAction,
  deleteMapFloorAction,
  deleteMapUnitAction,
  previewMapUnitsFileImportAction,
  previewMapUnitsUrlImportAction,
  quickUpdateUnitStatusAction,
  rotateMapWebhookSecretAction,
  toggleFloorPublishedAction,
  upsertMapFloorAction,
  upsertMapUnitAction,
} from "@/app/app/maps/actions";
import {
  MAP_UNIT_STATUS_LABELS,
  type MapFloorRow,
  type MapRenderItem,
  type MapUnitHistoryRow,
  type MapUnitRow,
  type MapUnitStatus,
  type PolygonPoint,
  type UnitImportPreview,
  type UnitImportRow,
} from "@/lib/maps/types";

type AdminTab = "units" | "floors" | "import" | "webhook";

const STATUS_BADGE: Record<MapUnitStatus, string> = {
  available: "bg-emerald-50 text-emerald-700 border-emerald-200",
  reserved: "bg-amber-50 text-amber-700 border-amber-200",
  leased: "bg-zinc-100 text-zinc-700 border-zinc-200",
};

interface Props {
  workspaceId: string;
  publicSlug: string;
  canEdit: boolean;
  canDelete: boolean;
  migrationReady: boolean;
  hasWebhookSecret: boolean;
  initialFloors: MapFloorRow[];
  initialUnits: MapUnitRow[];
  initialHistory: MapUnitHistoryRow[];
}

export function MapsAdminClient({
  workspaceId,
  publicSlug,
  canEdit,
  canDelete,
  migrationReady,
  hasWebhookSecret,
  initialFloors,
  initialUnits,
  initialHistory,
}: Props) {
  const router = useRouter();
  const confirmDialog = useConfirm();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<AdminTab>("units");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Filtro de unidades
  const [unitFloorFilter, setUnitFloorFilter] = useState<string>("all");
  const [unitSearch, setUnitSearch] = useState<string>("");

  // Modal de piso
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [editingFloorId, setEditingFloorId] = useState<string | undefined>(undefined);
  const [floorName, setFloorName] = useState("");
  const [floorSlug, setFloorSlug] = useState("");
  const [floorOrder, setFloorOrder] = useState("1");
  const [floorSvg, setFloorSvg] = useState("");
  const [floorVideo, setFloorVideo] = useState("");
  const [floorRendersJson, setFloorRendersJson] = useState("[]");
  const [floorPublished, setFloorPublished] = useState(true);

  // Modal de unidade
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<string | undefined>(undefined);
  const [unitFloorId, setUnitFloorId] = useState("");
  const [unitCode, setUnitCode] = useState("");
  const [unitArea, setUnitArea] = useState("");
  const [unitSegment, setUnitSegment] = useState("");
  const [unitStatus, setUnitStatus] = useState<MapUnitStatus>("available");
  const [unitAnchor, setUnitAnchor] = useState(false);
  const [unitPolygonJson, setUnitPolygonJson] = useState("");
  const [unitPhotosText, setUnitPhotosText] = useState("");
  const [unitNotes, setUnitNotes] = useState("");

  // Histórico por unidade
  const [historyUnitId, setHistoryUnitId] = useState<string | null>(null);

  // Importação
  const [importUrl, setImportUrl] = useState("");
  const [importPreview, setImportPreview] = useState<UnitImportPreview | null>(null);
  const [importParsedRows, setImportParsedRows] = useState<UnitImportRow[]>([]);
  const [importSource, setImportSource] = useState<string>("import");

  // Webhook secret
  const [generatedSecret, setGeneratedSecret] = useState<string | null>(null);

  const floorMap = useMemo(() => new Map(initialFloors.map((f) => [f.id, f])), [initialFloors]);
  const unitCodeMap = useMemo(() => new Map(initialUnits.map((u) => [u.id, u.code])), [initialUnits]);

  const visibleUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return initialUnits.filter((u) => {
      if (unitFloorFilter !== "all" && u.floor_id !== unitFloorFilter) return false;
      if (
        q &&
        !u.code.toLowerCase().includes(q) &&
        !(u.suggested_segment ?? "").toLowerCase().includes(q) &&
        !(u.notes ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [initialUnits, unitFloorFilter, unitSearch]);

  const unitHistoryItems = useMemo(() => {
    if (!historyUnitId) return [];
    return initialHistory.filter((h) => h.unit_id === historyUnitId);
  }, [initialHistory, historyUnitId]);

  function openNewFloor() {
    setEditingFloorId(undefined);
    setFloorName("");
    setFloorSlug("");
    setFloorOrder(String(initialFloors.length + 1));
    setFloorSvg("");
    setFloorVideo("");
    setFloorRendersJson("[]");
    setFloorPublished(true);
    setFloorModalOpen(true);
  }

  function openEditFloor(f: MapFloorRow) {
    setEditingFloorId(f.id);
    setFloorName(f.name);
    setFloorSlug(f.slug);
    setFloorOrder(String(f.floor_order));
    setFloorSvg(f.svg_outline ?? "");
    setFloorVideo(f.hero_video_url ?? "");
    setFloorRendersJson(JSON.stringify(f.renders ?? [], null, 2));
    setFloorPublished(f.is_published);
    setFloorModalOpen(true);
  }

  function handleSaveFloor(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    let renders: MapRenderItem[] = [];
    if (floorRendersJson.trim()) {
      try {
        const parsed = JSON.parse(floorRendersJson);
        if (!Array.isArray(parsed)) throw new Error("Renders deve ser uma lista JSON.");
        renders = parsed as MapRenderItem[];
      } catch {
        setFeedback({ ok: false, text: "JSON de renders inválido. Use uma lista ex.: [{\"title\":\"Fachada\",\"url\":\"https://...\"}]." });
        return;
      }
    }

    startTransition(async () => {
      const res = await upsertMapFloorAction({
        id: editingFloorId,
        name: floorName,
        slug: floorSlug || undefined,
        floor_order: Number(floorOrder) || 0,
        svg_outline: floorSvg || null,
        hero_video_url: floorVideo || null,
        renders,
        is_published: floorPublished,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFloorModalOpen(false);
      setFeedback({ ok: true, text: res.message ?? "Piso salvo." });
      router.refresh();
    });
  }

  function openNewUnit() {
    setEditingUnitId(undefined);
    setUnitFloorId(initialFloors[0]?.id ?? "");
    setUnitCode("");
    setUnitArea("");
    setUnitSegment("");
    setUnitStatus("available");
    setUnitAnchor(false);
    setUnitPolygonJson("");
    setUnitPhotosText("");
    setUnitNotes("");
    setUnitModalOpen(true);
  }

  function openEditUnit(u: MapUnitRow) {
    setEditingUnitId(u.id);
    setUnitFloorId(u.floor_id);
    setUnitCode(u.code);
    setUnitArea(u.area_m2 !== null ? String(u.area_m2) : "");
    setUnitSegment(u.suggested_segment ?? "");
    setUnitStatus(u.status);
    setUnitAnchor(u.is_anchor);
    setUnitPolygonJson(u.polygon ? JSON.stringify(u.polygon) : "");
    setUnitPhotosText((u.photos ?? []).join("\n"));
    setUnitNotes(u.notes ?? "");
    setUnitModalOpen(true);
  }

  function handleSaveUnit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    let polygon: PolygonPoint[] | null = null;
    if (unitPolygonJson.trim()) {
      try {
        const parsed = JSON.parse(unitPolygonJson);
        if (!Array.isArray(parsed) || parsed.length < 3) {
          throw new Error("Polígono precisa de ao menos 3 pontos [{x,y}].");
        }
        polygon = parsed as PolygonPoint[];
      } catch {
        setFeedback({
          ok: false,
          text: 'JSON de polígono inválido. Use ex.: [{"x":80,"y":80},{"x":220,"y":80},{"x":220,"y":180},{"x":80,"y":180}].',
        });
        return;
      }
    }

    const photos = unitPhotosText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedArea = unitArea.trim() ? Number(unitArea.replace(",", ".")) : null;
    if (unitArea.trim() && (parsedArea === null || !Number.isFinite(parsedArea) || parsedArea < 0)) {
      setFeedback({ ok: false, text: "Área em m² inválida." });
      return;
    }

    startTransition(async () => {
      const res = await upsertMapUnitAction({
        id: editingUnitId,
        floor_id: unitFloorId,
        code: unitCode,
        area_m2: parsedArea,
        suggested_segment: unitSegment || null,
        status: unitStatus,
        is_anchor: unitAnchor,
        polygon,
        photos,
        notes: unitNotes || null,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setUnitModalOpen(false);
      setFeedback({ ok: true, text: res.message ?? "Unidade salva." });
      router.refresh();
    });
  }

  function handleQuickStatus(unitId: string, newStatus: MapUnitStatus) {
    setFeedback(null);
    startTransition(async () => {
      const res = await quickUpdateUnitStatusAction(unitId, newStatus);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message ?? "Status atualizado.") : res.error });
      if (res.ok) router.refresh();
    });
  }

  function handleFileImport(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await previewMapUnitsFileImportAction(formData);
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao processar arquivo." : res.error });
        return;
      }
      setImportPreview(res.data.preview);
      setImportParsedRows(res.data.parsedRows);
      setImportSource(`upload:${res.data.sourceFormat}`);
    });
  }

  function handleUrlImport(e: React.FormEvent) {
    e.preventDefault();
    if (!importUrl.trim()) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await previewMapUnitsUrlImportAction(importUrl.trim());
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao consultar URL." : res.error });
        return;
      }
      setImportPreview(res.data.preview);
      setImportParsedRows(res.data.parsedRows);
      setImportSource(res.data.sourceFormat);
    });
  }

  function handleConfirmImport() {
    if (!importPreview?.canApply || importParsedRows.length === 0) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await confirmMapUnitsImportAction(importParsedRows, importSource);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setImportPreview(null);
      setImportParsedRows([]);
      setFeedback({ ok: true, text: res.message ?? "Importação aplicada com sucesso." });
      router.refresh();
    });
  }

  function handleRotateSecret() {
    setFeedback(null);
    startTransition(async () => {
      const res = await rotateMapWebhookSecretAction();
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Erro ao gerar segredo." : res.error });
        return;
      }
      setGeneratedSecret(res.data.secret);
      setFeedback({ ok: true, text: res.message ?? "Segredo gerado." });
      router.refresh();
    });
  }

  if (!migrationReady) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-semibold">Migration 0037 pendente</p>
        <p className="mt-1 text-xs">
          Aplique <code>supabase/migrations/0037_map_units_and_history.sql</code> no banco para habilitar a gestão de
          pisos, unidades e histórico. Enquanto isso, a vitrine pública <code>/mapa/{publicSlug}</code> exibe a planta de
          exemplo.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Barra superior: resumo + link público */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600">
          <span>
            <strong className="text-zinc-900">{initialFloors.length}</strong> piso(s)
          </span>
          <span>
            <strong className="text-zinc-900">{initialUnits.length}</strong> unidade(s)
          </span>
          <span className="text-emerald-700">
            <strong>{initialUnits.filter((u) => u.status === "available").length}</strong> disponíveis
          </span>
          <span className="text-amber-700">
            <strong>{initialUnits.filter((u) => u.status === "reserved").length}</strong> reservadas
          </span>
          <span className="text-zinc-600">
            <strong>{initialUnits.filter((u) => u.status === "leased").length}</strong> locadas
          </span>
        </div>

        <a
          href={`/mapa/${publicSlug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800"
        >
          Abrir mapa público (/mapa/{publicSlug}) <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Abas */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-2">
        {(
          [
            { key: "units", label: "Unidades", icon: Store },
            { key: "floors", label: "Pisos & Mídia", icon: Layers },
            { key: "import", label: "Importar Planilha / PDF / URL", icon: FileSpreadsheet },
            { key: "webhook", label: "Webhook & Histórico", icon: Webhook },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active ? "bg-indigo-600 text-white" : "bg-white text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* ABA: UNIDADES */}
      {tab === "units" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="Buscar código, segmento ou obs..."
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <select
                value={unitFloorFilter}
                onChange={(e) => setUnitFloorFilter(e.target.value)}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">Todos os pisos</option>
                {initialFloors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            {canEdit && (
              <button
                type="button"
                onClick={openNewUnit}
                disabled={initialFloors.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Nova unidade
              </button>
            )}
          </div>

          {initialFloors.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center text-xs text-zinc-500">
              Crie ao menos um piso na aba <strong>Pisos & Mídia</strong> antes de cadastrar unidades.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-100 bg-zinc-50 text-[11px] font-semibold text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">Código</th>
                    <th className="px-4 py-3">Piso</th>
                    <th className="px-4 py-3">Área (m²)</th>
                    <th className="px-4 py-3">Segmento sugerido</th>
                    <th className="px-4 py-3">Status (troca rápida)</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {visibleUnits.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                        Nenhuma unidade cadastrada ou correspondente ao filtro.
                      </td>
                    </tr>
                  ) : (
                    visibleUnits.map((u) => (
                      <tr key={u.id} className="hover:bg-zinc-50/60">
                        <td className="px-4 py-3 font-bold text-zinc-900">
                          {u.code}
                          {u.is_anchor && (
                            <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              Âncora
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-zinc-600">{floorMap.get(u.floor_id)?.name ?? "—"}</td>
                        <td className="px-4 py-3 text-zinc-700">{u.area_m2 !== null ? `${u.area_m2} m²` : "—"}</td>
                        <td className="px-4 py-3 text-zinc-600">{u.suggested_segment || "—"}</td>
                        <td className="px-4 py-3">
                          {canEdit ? (
                            <select
                              value={u.status}
                              disabled={isPending}
                              onChange={(e) => handleQuickStatus(u.id, e.target.value as MapUnitStatus)}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${STATUS_BADGE[u.status]}`}
                            >
                              <option value="available">Disponível</option>
                              <option value="reserved">Reservada</option>
                              <option value="leased">Locada</option>
                            </select>
                          ) : (
                            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[u.status]}`}>
                              {MAP_UNIT_STATUS_LABELS[u.status]}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setHistoryUnitId(u.id)}
                              title="Ver histórico da unidade"
                              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditUnit(u)}
                                title="Editar unidade"
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirmDialog({
                                    title: "Excluir unidade do mapa",
                                    description: `Tem certeza que deseja excluir a unidade ${u.code}? Esta ação não pode ser desfeita.`,
                                    confirmLabel: "Excluir unidade",
                                    danger: true,
                                  });
                                  if (!ok) return;
                                  startTransition(async () => {
                                    const res = await deleteMapUnitAction(u.id);
                                    setFeedback({ ok: res.ok, text: res.ok ? "Unidade excluída." : res.error });
                                    if (res.ok) router.refresh();
                                  });
                                }}
                                title="Excluir unidade"
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ABA: PISOS */}
      {tab === "floors" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-zinc-500">
              Cadastre cada piso com contorno SVG opcional, vídeo de abertura e galeria de renders.
            </p>
            {canEdit && (
              <button
                type="button"
                onClick={openNewFloor}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" /> Novo piso
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {initialFloors.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center text-xs text-zinc-500">
                Nenhum piso cadastrado ainda.
              </div>
            ) : (
              initialFloors.map((f) => {
                const count = initialUnits.filter((u) => u.floor_id === f.id).length;
                return (
                  <div key={f.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-zinc-900">{f.name}</p>
                        <p className="text-[11px] text-zinc-500">
                          Ordem {f.floor_order} • slug: <code>{f.slug}</code> • {count} unidade(s)
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          f.is_published ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {f.is_published ? "Publicado" : "Rascunho"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditFloor(f)}
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              startTransition(async () => {
                                const res = await toggleFloorPublishedAction(f.id, !f.is_published);
                                setFeedback({ ok: res.ok, text: res.ok ? (res.message ?? "Atualizado.") : res.error });
                                if (res.ok) router.refresh();
                              })
                            }
                            className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            {f.is_published ? "Ocultar" : "Publicar"}
                          </button>
                        </>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await confirmDialog({
                              title: "Excluir piso do mapa",
                              description: `Tem certeza que deseja excluir o piso "${f.name}" e todas as suas unidades? Esta ação não pode ser desfeita.`,
                              confirmLabel: "Excluir piso",
                              danger: true,
                            });
                            if (!ok) return;
                            startTransition(async () => {
                              const res = await deleteMapFloorAction(f.id);
                              setFeedback({ ok: res.ok, text: res.ok ? "Piso excluído." : res.error });
                              if (res.ok) router.refresh();
                            });
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                        >
                          Excluir
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ABA: IMPORTAÇÃO (XLSX / CSV / PDF / URL) COM PRÉ-VISUALIZAÇÃO DE DIFF */}
      {tab === "import" && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Upload de arquivo */}
            <form onSubmit={handleFileImport} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Upload className="h-4 w-4 text-indigo-600" /> Upload de Planilha (XLSX / CSV) ou PDF
              </h3>
              <p className="text-xs text-zinc-500">
                Template esperado: colunas <code>código</code>, <code>status</code> (Disponível, Reservada, Locada),{" "}
                <code>área</code> e <code>observações</code>. Somente unidades existentes são atualizadas — nada é apagado.
              </p>
              <input
                type="file"
                name="file"
                accept=".xlsx,.csv,.pdf"
                required
                className="block w-full rounded-xl border border-zinc-200 bg-zinc-50 p-2 text-xs text-zinc-700"
              />
              <button
                type="submit"
                disabled={isPending || !canEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {isPending ? "Analisando..." : "Gerar pré-visualização (Diff)"}
              </button>
            </form>

            {/* URL de planilha publicada */}
            <form onSubmit={handleUrlImport} className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Link2 className="h-4 w-4 text-indigo-600" /> Importar por URL de Planilha Publicada
              </h3>
              <p className="text-xs text-zinc-500">
                Cole o link direto de uma planilha CSV/XLSX publicada (ex.: Google Sheets publicado em CSV).
              </p>
              <input
                type="url"
                value={importUrl}
                onChange={(e) => setImportUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/.../export?format=csv"
                required
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={isPending || !canEdit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {isPending ? "Consultando URL..." : "Consultar e pré-visualizar"}
              </button>
            </form>
          </div>

          {/* Pré-visualização com diff exato */}
          {importPreview && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-zinc-900">Pré-visualização da Importação</h4>
                  <p className="text-xs text-zinc-500">
                    {importPreview.totalParsed} linha(s) lida(s) • {importPreview.changes.length} alteração(ões) •{" "}
                    {importPreview.unchangedCount} sem mudança • {importPreview.errors.length} erro(s)
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview(null);
                      setImportParsedRows([]);
                    }}
                    className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                  >
                    Descartar
                  </button>
                  <button
                    type="button"
                    disabled={!importPreview.canApply || isPending}
                    onClick={handleConfirmImport}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isPending ? "Aplicando..." : `Confirmar ${importPreview.changes.length} atualização(ões)`}
                  </button>
                </div>
              </div>

              {importPreview.errors.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 space-y-1.5">
                  <p className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4" /> Importação bloqueada (regra tudo-ou-nada): nenhuma alteração
                    será aplicada até corrigir os erros abaixo.
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {importPreview.errors.map((err, i) => (
                      <li key={i}>{err.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {importPreview.changes.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-zinc-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-100 bg-zinc-50 text-[11px] font-semibold text-zinc-500">
                      <tr>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Status (antes → depois)</th>
                        <th className="px-3 py-2">Área (antes → depois)</th>
                        <th className="px-3 py-2">Observações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {importPreview.changes.map((ch) => (
                        <tr key={ch.unitId}>
                          <td className="px-3 py-2 font-bold text-zinc-900">{ch.code}</td>
                          <td className="px-3 py-2">
                            {ch.previousStatus === ch.newStatus ? (
                              <span className="text-zinc-500">{MAP_UNIT_STATUS_LABELS[ch.newStatus]}</span>
                            ) : (
                              <span>
                                <span className="line-through text-zinc-400">
                                  {MAP_UNIT_STATUS_LABELS[ch.previousStatus]}
                                </span>{" "}
                                → <strong className="text-indigo-700">{MAP_UNIT_STATUS_LABELS[ch.newStatus]}</strong>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {ch.previousArea === ch.newArea ? (
                              <span className="text-zinc-500">{ch.newArea ?? "—"}</span>
                            ) : (
                              <span>
                                <span className="line-through text-zinc-400">{ch.previousArea ?? "—"}</span> →{" "}
                                <strong className="text-indigo-700">{ch.newArea ?? "—"}</strong>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-zinc-600">{ch.newNotes ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ABA: WEBHOOK & HISTÓRICO */}
      {tab === "webhook" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                  <KeyRound className="h-4 w-4 text-indigo-600" /> Webhook Dedicado de Atualização de Plantas
                </h3>
                <p className="text-xs text-zinc-500">
                  Envie atualizações automáticas do seu ERP ou planilha via POST autenticado por segredo do workspace.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleRotateSecret}
                  className="rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  {hasWebhookSecret ? "Rotacionar segredo" : "Gerar segredo"}
                </button>
              )}
            </div>

            <div className="rounded-xl bg-zinc-50 p-3 text-xs font-mono text-zinc-700">
              POST /api/webhooks/map-units/{workspaceId}
              <br />
              Header: x-map-webhook-secret: {hasWebhookSecret ? "•••••••• (configurado)" : "(não configurado)"}
            </div>

            {generatedSecret && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-bold">Novo segredo (copie agora, exibido uma única vez):</p>
                <code className="mt-1 block break-all font-mono">{generatedSecret}</code>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white shadow-2xs overflow-x-auto">
            <div className="border-b border-zinc-100 px-4 py-3">
              <h3 className="text-sm font-bold text-zinc-900">Histórico Recente de Alterações</h3>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 bg-zinc-50 text-[11px] font-semibold text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Data</th>
                  <th className="px-4 py-2.5">Unidade</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Área</th>
                  <th className="px-4 py-2.5">Origem</th>
                  <th className="px-4 py-2.5">Observações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {initialHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                      Nenhuma alteração registrada ainda.
                    </td>
                  </tr>
                ) : (
                  initialHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="px-4 py-2.5 text-zinc-500">
                        {h.created_at ? new Date(h.created_at).toLocaleString("pt-BR") : "—"}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-zinc-900">
                        {unitCodeMap.get(h.unit_id) ?? h.unit_id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-700">
                        {h.previous_status ?? "—"} → <strong>{h.new_status ?? "—"}</strong>
                      </td>
                      <td className="px-4 py-2.5 text-zinc-700">
                        {h.previous_area ?? "—"} → {h.new_area ?? "—"}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-500">{h.source}</td>
                      <td className="px-4 py-2.5 text-zinc-600">{h.notes ?? "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR / EDITAR PISO */}
      {floorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleSaveFloor}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
              <h3 className="text-sm font-bold text-zinc-900">{editingFloorId ? "Editar Piso" : "Novo Piso"}</h3>
              <button type="button" onClick={() => setFloorModalOpen(false)} className="text-zinc-400 hover:text-zinc-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Nome do piso *</label>
                <input
                  required
                  value={floorName}
                  onChange={(e) => setFloorName(e.target.value)}
                  placeholder="Ex.: Piso 1 — Térreo"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Ordem</label>
                <input
                  type="number"
                  value={floorOrder}
                  onChange={(e) => setFloorOrder(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Slug (opcional)</label>
              <input
                value={floorSlug}
                onChange={(e) => setFloorSlug(e.target.value)}
                placeholder="piso-1-terreo"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">URL do vídeo de abertura (opcional)</label>
              <input
                value={floorVideo}
                onChange={(e) => setFloorVideo(e.target.value)}
                placeholder="https://.../video.mp4"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Contorno SVG (atributo d, viewBox 1000x600)</label>
              <textarea
                rows={2}
                value={floorSvg}
                onChange={(e) => setFloorSvg(e.target.value)}
                placeholder="M 40 40 L 960 40 L 960 560 L 40 560 Z"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Renders JSON</label>
              <textarea
                rows={3}
                value={floorRendersJson}
                onChange={(e) => setFloorRendersJson(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={floorPublished}
                onChange={(e) => setFloorPublished(e.target.checked)}
              />
              Publicado no mapa público
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFloorModalOpen(false)}
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {isPending ? "Salvando..." : "Salvar piso"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CRIAR / EDITAR UNIDADE */}
      {unitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleSaveUnit}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
              <h3 className="text-sm font-bold text-zinc-900">{editingUnitId ? "Editar Unidade" : "Nova Unidade"}</h3>
              <button type="button" onClick={() => setUnitModalOpen(false)} className="text-zinc-400 hover:text-zinc-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Código *</label>
                <input
                  required
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  placeholder="L101"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Piso *</label>
                <select
                  required
                  value={unitFloorId}
                  onChange={(e) => setUnitFloorId(e.target.value)}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                >
                  {initialFloors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Área (m²)</label>
                <input
                  value={unitArea}
                  onChange={(e) => setUnitArea(e.target.value)}
                  placeholder="68.5"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-700">Status</label>
                <select
                  value={unitStatus}
                  onChange={(e) => setUnitStatus(e.target.value as MapUnitStatus)}
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
                >
                  <option value="available">Disponível</option>
                  <option value="reserved">Reservada</option>
                  <option value="leased">Locada</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Segmento sugerido</label>
              <input
                value={unitSegment}
                onChange={(e) => setUnitSegment(e.target.value)}
                placeholder="Ex.: Gastronomia, Moda, Serviços"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input type="checkbox" checked={unitAnchor} onChange={(e) => setUnitAnchor(e.target.checked)} />
              Unidade Âncora / Grande espaço
            </label>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Polígono JSON (opcional, viewBox 1000x600)</label>
              <textarea
                rows={2}
                value={unitPolygonJson}
                onChange={(e) => setUnitPolygonJson(e.target.value)}
                placeholder='[{"x":80,"y":80},{"x":220,"y":80},{"x":220,"y":180},{"x":80,"y":180}]'
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">URLs de fotos (1 por linha)</label>
              <textarea
                rows={2}
                value={unitPhotosText}
                onChange={(e) => setUnitPhotosText(e.target.value)}
                placeholder="https://.../foto1.jpg"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-700">Observações internas (não exibidas na vitrine pública)</label>
              <textarea
                rows={2}
                value={unitNotes}
                onChange={(e) => setUnitNotes(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUnitModalOpen(false)}
                className="rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                {isPending ? "Salvando..." : "Salvar unidade"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: HISTÓRICO DA UNIDADE */}
      {historyUnitId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
              <h3 className="text-sm font-bold text-zinc-900">
                Histórico da unidade {unitCodeMap.get(historyUnitId) ?? ""}
              </h3>
              <button type="button" onClick={() => setHistoryUnitId(null)} className="text-zinc-400 hover:text-zinc-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            {unitHistoryItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">Nenhuma mudança registrada para esta unidade.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-xs">
                {unitHistoryItems.map((h) => (
                  <li key={h.id} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>{h.source}</span>
                      <span>{h.created_at ? new Date(h.created_at).toLocaleString("pt-BR") : ""}</span>
                    </div>
                    <p className="text-zinc-800">
                      Status: <strong>{h.previous_status ?? "—"}</strong> → <strong>{h.new_status ?? "—"}</strong>
                      {h.previous_area !== h.new_area && (
                        <>
                          {" "}
                          • Área: {h.previous_area ?? "—"} → {h.new_area ?? "—"} m²
                        </>
                      )}
                    </p>
                    {h.notes && <p className="text-[11px] text-zinc-500">{h.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
