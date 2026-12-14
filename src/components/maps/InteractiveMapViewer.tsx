"use client";

import { useMemo, useState } from "react";
import {
  Box,
  CheckCircle2,
  Filter,
  Layers,
  List,
  Map as MapIcon,
  MessageCircle,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  MAP_UNIT_STATUS_LABELS,
  type MapUnitStatus,
  type PolygonPoint,
  type PublicMapPayload,
  type PublicMapUnit,
} from "@/lib/maps/types";

const STATUS_STYLE: Record<
  MapUnitStatus,
  { fill: string; stroke: string; extrude: string; badge: string; dot: string }
> = {
  available: {
    fill: "#10b981",
    stroke: "#047857",
    extrude: "#059669",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    dot: "bg-emerald-500",
  },
  reserved: {
    fill: "#f59e0b",
    stroke: "#b45309",
    extrude: "#d97706",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    dot: "bg-amber-500",
  },
  leased: {
    fill: "#94a3b8",
    stroke: "#475569",
    extrude: "#64748b",
    badge: "bg-zinc-200 text-zinc-700 border-zinc-300",
    dot: "bg-zinc-400",
  },
};

function pointsToSvg(points: PolygonPoint[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(" ");
}

function polygonCenter(points: PolygonPoint[]): { x: number; y: number } {
  const sum = points.reduce(
    (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
    { x: 0, y: 0 },
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function fallbackPolygon(index: number): PolygonPoint[] {
  const col = index % 5;
  const row = Math.floor(index / 5);
  const x = 80 + col * 170;
  const y = 80 + row * 125;
  const w = 145;
  const h = 98;
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

export default function InteractiveMapViewer({ payload }: { payload: PublicMapPayload }) {
  const [selectedFloorId, setSelectedFloorId] = useState<string>(payload.floors[0]?.id ?? "");
  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [mobileTab, setMobileTab] = useState<"map" | "list">("map");
  const [rotationZ, setRotationZ] = useState<number>(-18);
  const [zoom, setZoom] = useState<number>(1);

  // Filtros
  const [statusFilter, setStatusFilter] = useState<"all" | MapUnitStatus>("all");
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [minArea, setMinArea] = useState<string>("");
  const [maxArea, setMaxArea] = useState<string>("");
  const [searchCode, setSearchCode] = useState<string>("");

  // Unidade selecionada & formulário de interesse
  const [selectedUnit, setSelectedUnit] = useState<PublicMapUnit | null>(null);
  const [leadName, setLeadName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadInterest, setLeadInterest] = useState("");
  const [lgpdConsent, setLgpdConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const floorById = useMemo(
    () => new Map(payload.floors.map((f) => [f.id, f])),
    [payload.floors],
  );

  const activeFloor = floorById.get(selectedFloorId) ?? payload.floors[0] ?? null;

  const segments = useMemo(() => {
    const set = new Set<string>();
    for (const u of payload.units) {
      if (u.suggested_segment?.trim()) set.add(u.suggested_segment.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [payload.units]);

  const filteredUnits = useMemo(() => {
    const minVal = minArea.trim() ? Number(minArea.replace(",", ".")) : null;
    const maxVal = maxArea.trim() ? Number(maxArea.replace(",", ".")) : null;
    const q = searchCode.trim().toLowerCase();

    return payload.units.filter((u) => {
      if (activeFloor && u.floor_id !== activeFloor.id) return false;
      if (statusFilter !== "all" && u.status !== statusFilter) return false;
      if (segmentFilter !== "all" && (u.suggested_segment ?? "") !== segmentFilter) return false;
      if (minVal !== null && Number.isFinite(minVal) && (u.area_m2 === null || u.area_m2 < minVal)) {
        return false;
      }
      if (maxVal !== null && Number.isFinite(maxVal) && (u.area_m2 === null || u.area_m2 > maxVal)) {
        return false;
      }
      if (q && !u.code.toLowerCase().includes(q) && !(u.suggested_segment ?? "").toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [payload.units, activeFloor, statusFilter, segmentFilter, minArea, maxArea, searchCode]);

  const floorUnitsAll = useMemo(
    () => payload.units.filter((u) => !activeFloor || u.floor_id === activeFloor.id),
    [payload.units, activeFloor],
  );

  const filteredIdSet = useMemo(() => new Set(filteredUnits.map((u) => u.id)), [filteredUnits]);

  function openUnit(unit: PublicMapUnit) {
    setSelectedUnit(unit);
    setSubmitFeedback(null);
    setLeadInterest(
      `Tenho interesse na unidade ${unit.code}${unit.area_m2 ? ` (${unit.area_m2} m²)` : ""}.`,
    );
  }

  async function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUnit) return;
    setSubmitFeedback(null);

    if (!payload.publicKey) {
      setSubmitFeedback({
        ok: false,
        message:
          "Chave pública de captação de leads ainda não configurada neste workspace. Utilize o botão de WhatsApp ou configure a chave em Conexões.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/public/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Workspace-Key": payload.publicKey,
        },
        body: JSON.stringify({
          publicKey: payload.publicKey,
          name: leadName.trim(),
          phone: leadPhone.trim(),
          email: leadEmail.trim(),
          interest: leadInterest.trim() || `Interesse na unidade ${selectedUnit.code}`,
          unit: selectedUnit.code,
          source: "mapa",
          lgpdConsent,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setSubmitFeedback({
          ok: false,
          message: json.error || "Não foi possível enviar seu interesse. Verifique os dados informados.",
        });
      } else {
        setSubmitFeedback({
          ok: true,
          message: `Interesse registrado para a unidade ${selectedUnit.code}! Nosso time comercial entrará em contato em breve.`,
        });
        setLeadName("");
        setLeadPhone("");
        setLeadEmail("");
      }
    } catch {
      setSubmitFeedback({
        ok: false,
        message: "Erro de conexão ao enviar o formulário. Tente novamente.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const selectedUnitFloor = selectedUnit ? floorById.get(selectedUnit.floor_id) : null;
  const waClean = payload.whatsappNumber ? payload.whatsappNumber.replace(/\D/g, "") : "";
  const selectedUnitWaHref =
    selectedUnit && waClean
      ? `https://wa.me/${waClean}?text=${encodeURIComponent(
          `Olá! Vi a unidade ${selectedUnit.code}${
            selectedUnitFloor ? ` (${selectedUnitFloor.name})` : ""
          }${selectedUnit.area_m2 ? ` com ${selectedUnit.area_m2} m²` : ""} no mapa interativo de ${
            payload.workspaceName
          } e gostaria de mais informações.`,
        )}`
      : null;

  return (
    <div className="space-y-5">
      {/* Abas de Piso + Modo Mobile (Mapa / Lista) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
            <Layers className="h-4 w-4" /> Pisos:
          </span>
          {payload.floors.map((floor) => {
            const count = payload.units.filter((u) => u.floor_id === floor.id).length;
            const active = activeFloor?.id === floor.id;
            return (
              <button
                key={floor.id}
                type="button"
                onClick={() => {
                  setSelectedFloorId(floor.id);
                  setSelectedUnit(null);
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-zinc-900 text-white shadow-xs"
                    : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                {floor.name}{" "}
                <span className={`ml-1 text-[10px] ${active ? "text-zinc-300" : "text-zinc-500"}`}>({count})</span>
              </button>
            );
          })}
        </div>

        {/* Alternador Mobile Mapa/Lista + 3D/2D */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 sm:hidden">
            <button
              type="button"
              onClick={() => setMobileTab("map")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                mobileTab === "map" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" /> Planta
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("list")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                mobileTab === "list" ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-500"
              }`}
            >
              <List className="h-3.5 w-3.5" /> Lista ({filteredUnits.length})
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("3d")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === "3d" ? "bg-indigo-600 text-white shadow-2xs" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Box className="h-3.5 w-3.5" /> 3D
            </button>
            <button
              type="button"
              onClick={() => setViewMode("2d")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                viewMode === "2d" ? "bg-indigo-600 text-white shadow-2xs" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" /> 2D
            </button>
          </div>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            placeholder="Buscar código ou segmento..."
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-xs text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "all" | MapUnitStatus)}
          aria-label="Filtrar por status"
          className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
        >
          <option value="all">Todos os status</option>
          <option value="available">Disponível</option>
          <option value="reserved">Reservada</option>
          <option value="leased">Locada</option>
        </select>

        <select
          value={segmentFilter}
          onChange={(e) => setSegmentFilter(e.target.value)}
          aria-label="Filtrar por segmento"
          className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
        >
          <option value="all">Todos os segmentos</option>
          {segments.map((seg) => (
            <option key={seg} value={seg}>
              {seg}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            value={minArea}
            onChange={(e) => setMinArea(e.target.value)}
            placeholder="Área mín (m²)"
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <input
            type="number"
            min={0}
            value={maxArea}
            onChange={(e) => setMaxArea(e.target.value)}
            placeholder="Área máx (m²)"
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs text-zinc-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-zinc-600">
          <span className="inline-flex items-center gap-1 font-medium">
            <Filter className="h-3.5 w-3.5 text-zinc-400" /> {filteredUnits.length} de {floorUnitsAll.length}
          </span>
          {(statusFilter !== "all" || segmentFilter !== "all" || minArea || maxArea || searchCode) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setSegmentFilter("all");
                setMinArea("");
                setMaxArea("");
                setSearchCode("");
              }}
              className="font-semibold text-indigo-600 hover:underline"
            >
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* Área principal: Canvas 3D/2.5D + Lista lateral */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Visualização 3D/2.5D Extrudada */}
        <div
          className={`rounded-2xl border border-zinc-200 bg-white shadow-2xs lg:col-span-8 ${
            mobileTab === "list" ? "hidden sm:block" : "block"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
            <div>
              <p className="text-xs font-bold text-zinc-900">{activeFloor?.name ?? "Planta"}</p>
              <p className="text-[11px] text-zinc-500">
                Clique em uma unidade para ver detalhes e solicitar proposta
              </p>
            </div>
            <div className="flex items-center gap-1">
              {viewMode === "3d" && (
                <>
                  <button
                    type="button"
                    onClick={() => setRotationZ((r) => r - 15)}
                    title="Girar à esquerda"
                    className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotationZ((r) => r + 15)}
                    title="Girar à direita"
                    className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.15) * 100) / 100))}
                title="Diminuir zoom"
                className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.15) * 100) / 100))}
                title="Aumentar zoom"
                className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-50"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRotationZ(-18);
                  setZoom(1);
                }}
                className="ml-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
              >
                Resetar
              </button>
            </div>
          </div>

          <div
            className="relative overflow-hidden bg-gradient-to-b from-slate-100 via-zinc-50 to-slate-100 p-4 sm:p-6"
            style={{ minHeight: 430, perspective: viewMode === "3d" ? "1150px" : undefined }}
          >
            <div
              className="mx-auto transition-transform duration-300 ease-out"
              style={{
                maxWidth: 820,
                transform:
                  viewMode === "3d"
                    ? `scale(${zoom}) rotateX(46deg) rotateZ(${rotationZ}deg)`
                    : `scale(${zoom})`,
                transformStyle: "preserve-3d",
              }}
            >
              <svg
                viewBox="0 0 1000 600"
                className="w-full drop-shadow-xl"
                role="img"
                aria-label={`Planta interativa de ${activeFloor?.name ?? "piso"}`}
              >
                {/* Base extrudada do piso no modo 3D */}
                {viewMode === "3d" && (
                  <g transform="translate(10, 16)" opacity={0.28}>
                    {activeFloor?.svg_outline ? (
                      <path d={activeFloor.svg_outline} fill="#0f172a" />
                    ) : (
                      <rect x="30" y="30" width="940" height="540" rx="22" fill="#0f172a" />
                    )}
                  </g>
                )}

                {/* Laje / contorno do piso */}
                {activeFloor?.svg_outline ? (
                  <path
                    d={activeFloor.svg_outline}
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeWidth="4"
                  />
                ) : (
                  <rect
                    x="30"
                    y="30"
                    width="940"
                    height="540"
                    rx="22"
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeWidth="4"
                  />
                )}

                {/* Corredor central decorativo */}
                <rect
                  x="75"
                  y="265"
                  width="850"
                  height="68"
                  rx="14"
                  fill="#f1f5f9"
                  stroke="#e2e8f0"
                  strokeDasharray="6 6"
                />
                <text
                  x="500"
                  y="304"
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="14"
                  fontWeight="600"
                  letterSpacing="3"
                >
                  CIRCULAÇÃO PRINCIPAL
                </text>

                {/* Unidades */}
                {floorUnitsAll.map((unit, idx) => {
                  const pts = unit.polygon && unit.polygon.length >= 3 ? unit.polygon : fallbackPolygon(idx);
                  const style = STATUS_STYLE[unit.status];
                  const matches = filteredIdSet.has(unit.id);
                  const isSelected = selectedUnit?.id === unit.id;
                  const center = polygonCenter(pts);
                  const extrudeOffset = viewMode === "3d" ? (unit.is_anchor ? 14 : 9) : 0;

                  return (
                    <g
                      key={unit.id}
                      onClick={() => openUnit(unit)}
                      className="cursor-pointer transition-opacity"
                      opacity={matches ? 1 : 0.22}
                      role="button"
                      tabIndex={0}
                      aria-label={`Unidade ${unit.code}, ${MAP_UNIT_STATUS_LABELS[unit.status]}`}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openUnit(unit);
                        }
                      }}
                    >
                      {/* Extrusão 2.5D (parede/volume) */}
                      {viewMode === "3d" && (
                        <polygon
                          points={pointsToSvg(
                            pts.map((p) => ({ x: p.x + extrudeOffset * 0.65, y: p.y + extrudeOffset })),
                          )}
                          fill={style.extrude}
                          opacity={0.75}
                        />
                      )}

                      {/* Face superior da unidade */}
                      <polygon
                        points={pointsToSvg(pts)}
                        fill={style.fill}
                        fillOpacity={isSelected ? 1 : 0.88}
                        stroke={isSelected ? "#1e1b4b" : style.stroke}
                        strokeWidth={isSelected ? 5 : unit.is_anchor ? 3 : 2}
                      />

                      {/* Rótulo da unidade */}
                      <text
                        x={center.x}
                        y={center.y - 4}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize={unit.is_anchor ? "18" : "15"}
                        fontWeight="700"
                      >
                        {unit.code}
                      </text>
                      {unit.area_m2 !== null && (
                        <text
                          x={center.x}
                          y={center.y + 15}
                          textAnchor="middle"
                          fill="#f8fafc"
                          fontSize="12"
                          fontWeight="600"
                        >
                          {unit.area_m2} m²
                        </text>
                      )}
                      {unit.is_anchor && (
                        <text
                          x={center.x}
                          y={center.y + 32}
                          textAnchor="middle"
                          fill="#fef08a"
                          fontSize="10"
                          fontWeight="700"
                        >
                          ★ ÂNCORA
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Legenda */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-4 py-2.5 text-[11px] text-zinc-600">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Disponível
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Reservada
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-400" /> Locada
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-indigo-700">
                <Sparkles className="h-3 w-3" /> ★ Âncora / Grande espaço
              </span>
            </div>
            <span className="text-zinc-400">Modo {viewMode.toUpperCase()} • Leve (JS/SVG puro)</span>
          </div>
        </div>

        {/* Lista de Unidades (sempre visível no desktop, aba no mobile) */}
        <div
          className={`flex flex-col rounded-2xl border border-zinc-200 bg-white shadow-2xs lg:col-span-4 ${
            mobileTab === "map" ? "hidden sm:flex" : "flex"
          }`}
        >
          <div className="border-b border-zinc-100 px-4 py-3">
            <p className="text-xs font-bold text-zinc-900">Unidades no piso ({filteredUnits.length})</p>
            <p className="text-[11px] text-zinc-500">Selecione uma unidade para abrir a ficha</p>
          </div>
          <div className="max-h-[470px] divide-y divide-zinc-100 overflow-y-auto">
            {filteredUnits.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500">
                Nenhuma unidade corresponde aos filtros aplicados.
              </p>
            ) : (
              filteredUnits.map((unit) => {
                const st = STATUS_STYLE[unit.status];
                const isSelected = selectedUnit?.id === unit.id;
                return (
                  <button
                    key={unit.id}
                    type="button"
                    onClick={() => openUnit(unit)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-zinc-50 ${
                      isSelected ? "bg-indigo-50/70" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-zinc-900">{unit.code}</span>
                        {unit.is_anchor && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            Âncora
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-zinc-500">
                        {unit.suggested_segment || "Segmento livre"}
                        {unit.area_m2 !== null ? ` • ${unit.area_m2} m²` : ""}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.badge}`}>
                      {MAP_UNIT_STATUS_LABELS[unit.status]}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Modal / Ficha da Unidade + Formulário de Interesse (POST /api/public/leads) */}
      {selectedUnit && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha da unidade ${selectedUnit.code}`}
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-extrabold text-zinc-900">Unidade {selectedUnit.code}</h3>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      STATUS_STYLE[selectedUnit.status].badge
                    }`}
                  >
                    {MAP_UNIT_STATUS_LABELS[selectedUnit.status]}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {selectedUnitFloor?.name ?? "Piso"}{" "}
                  {selectedUnit.area_m2 !== null ? `• ${selectedUnit.area_m2} m²` : ""}
                  {selectedUnit.is_anchor ? " • Espaço Âncora" : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUnit(null)}
                aria-label="Fechar ficha"
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {selectedUnit.suggested_segment && (
                <div className="rounded-xl bg-zinc-50 p-3 text-xs text-zinc-700">
                  <span className="font-semibold text-zinc-900">Segmento sugerido:</span>{" "}
                  {selectedUnit.suggested_segment}
                </div>
              )}

              {selectedUnit.photos.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {selectedUnit.photos.slice(0, 4).map((url, idx) => (
                    <img
                      key={`${url}-${idx}`}
                      src={url}
                      alt={`Foto ${idx + 1} da unidade ${selectedUnit.code}`}
                      loading="lazy"
                      className="h-28 w-full rounded-xl object-cover"
                    />
                  ))}
                </div>
              )}

              {selectedUnitWaHref && (
                <a
                  href={selectedUnitWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" /> Falar no WhatsApp sobre a unidade {selectedUnit.code}
                </a>
              )}

              <form onSubmit={handleLeadSubmit} className="space-y-3 border-t border-zinc-100 pt-4">
                <p className="text-xs font-bold text-zinc-900">Solicitar proposta ou agendar visita</p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">Nome completo *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={leadName}
                      onChange={(e) => setLeadName(e.target.value)}
                      placeholder="Seu nome"
                      className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">WhatsApp / Telefone *</label>
                    <input
                      type="tel"
                      required
                      minLength={8}
                      value={leadPhone}
                      onChange={(e) => setLeadPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-700">E-mail (opcional)</label>
                  <input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="voce@empresa.com.br"
                    className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-700">Mensagem / Interesse *</label>
                  <textarea
                    required
                    rows={2}
                    value={leadInterest}
                    onChange={(e) => setLeadInterest(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <label className="flex items-start gap-2 text-[11px] text-zinc-600">
                  <input
                    type="checkbox"
                    required
                    checked={lgpdConsent}
                    onChange={(e) => setLgpdConsent(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300"
                  />
                  <span>
                    Concordo com o contato comercial e o tratamento dos meus dados conforme a LGPD.
                  </span>
                </label>

                {submitFeedback && (
                  <div
                    className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                      submitFeedback.ok
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {submitFeedback.ok && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
                    <span>{submitFeedback.message}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting ? "Enviando interesse..." : `Tenho interesse na unidade ${selectedUnit.code}`}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
