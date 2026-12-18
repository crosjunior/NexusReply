"use client";

import { useEffect, useMemo, useState } from "react";
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import type {
  RouteResult,
  WayfindingEdge,
  WayfindingFloor,
  WayfindingNode,
} from "@/lib/wayfinding/types";

interface Props {
  floors: WayfindingFloor[];
  nodes: WayfindingNode[];
  edges: WayfindingEdge[];
  originNodeId: string | null;
  destinationNodeId: string | null;
  destinationLabel: string;
  route: RouteResult | null;
  primaryColor: string;
  accentColor: string;
}

export function WayfindingRouteMiniMap({
  floors,
  nodes,
  edges,
  originNodeId,
  destinationNodeId,
  destinationLabel,
  route,
  primaryColor,
  accentColor,
}: Props) {
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const originNode = originNodeId ? nodeById.get(originNodeId) ?? null : null;
  const destNode = destinationNodeId ? nodeById.get(destinationNodeId) ?? null : null;

  const initialFloorId =
    originNode?.floor_id ?? destNode?.floor_id ?? floors[0]?.id ?? "";

  const [activeFloorId, setActiveFloorId] = useState<string>(initialFloorId);
  const [zoom, setZoom] = useState(1);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const preferred = originNode?.floor_id ?? destNode?.floor_id ?? floors[0]?.id ?? "";
    if (preferred) setActiveFloorId(preferred);
    setZoom(1);
  }, [originNode?.floor_id, destNode?.floor_id, floors]);

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) ?? floors[0] ?? null,
    [floors, activeFloorId],
  );

  const floorEdges = useMemo(() => {
    if (!activeFloor) return [];
    return edges.filter((e) => {
      const a = nodeById.get(e.from_node_id);
      const b = nodeById.get(e.to_node_id);
      return a && b && a.floor_id === activeFloor.id && b.floor_id === activeFloor.id;
    });
  }, [edges, nodeById, activeFloor]);

  const routeFloorLines = useMemo(() => {
    if (!route?.found || !activeFloor) return [];
    const segs: Array<{ a: WayfindingNode; b: WayfindingNode }> = [];
    for (let i = 0; i < route.nodes.length - 1; i++) {
      const a = route.nodes[i];
      const b = route.nodes[i + 1];
      if (a.floor_id === activeFloor.id && b.floor_id === activeFloor.id) {
        segs.push({ a, b });
      }
    }
    return segs;
  }, [route, activeFloor]);

  const transitionNodesOnFloor = useMemo(() => {
    if (!route?.found || !activeFloor) return [];
    const out: WayfindingNode[] = [];
    for (let i = 0; i < route.nodes.length - 1; i++) {
      const a = route.nodes[i];
      const b = route.nodes[i + 1];
      if (a.floor_id !== b.floor_id) {
        if (a.floor_id === activeFloor.id) out.push(a);
        if (b.floor_id === activeFloor.id) out.push(b);
      }
    }
    return out;
  }, [route, activeFloor]);

  if (!activeFloor) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50 text-xs text-gray-500">
        Planta baixa ainda não cadastrada para este empreendimento.
      </div>
    );
  }

  // Centraliza o zoom em torno dos pontos relevantes do piso
  const focusPoints: Array<{ x: number; y: number }> = [];
  if (originNode && originNode.floor_id === activeFloor.id) {
    focusPoints.push({ x: originNode.pos_x, y: originNode.pos_y });
  }
  if (destNode && destNode.floor_id === activeFloor.id) {
    focusPoints.push({ x: destNode.pos_x, y: destNode.pos_y });
  }
  const centerX =
    focusPoints.length > 0
      ? focusPoints.reduce((s, p) => s + p.x, 0) / focusPoints.length
      : activeFloor.width_px / 2;
  const centerY =
    focusPoints.length > 0
      ? focusPoints.reduce((s, p) => s + p.y, 0) / focusPoints.length
      : activeFloor.height_px / 2;

  const vbW = activeFloor.width_px / zoom;
  const vbH = activeFloor.height_px / zoom;
  const vbX = Math.max(0, Math.min(activeFloor.width_px - vbW, centerX - vbW / 2));
  const vbY = Math.max(0, Math.min(activeFloor.height_px - vbH, centerY - vbH / 2));

  const mapContent = (
    <div className="space-y-2.5">
      {/* Alternador de Pisos (destaca pisos usados na rota) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {floors.map((fl) => {
            const seg = route?.found
              ? route.floorSegments.find((s) => s.floorId === fl.id)
              : null;
            const isActive = fl.id === activeFloor.id;
            const hasOrigin = originNode?.floor_id === fl.id;
            const hasDest = destNode?.floor_id === fl.id;

            return (
              <button
                key={fl.id}
                type="button"
                onClick={() => {
                  setActiveFloorId(fl.id);
                  setZoom(1);
                }}
                style={isActive ? { backgroundColor: primaryColor, color: "#fff" } : undefined}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  isActive
                    ? "shadow-xs"
                    : seg
                      ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                <span>{fl.name}</span>
                {hasOrigin && <span title="Você está neste piso">🧍</span>}
                {hasDest && <span title="Loja neste piso">📍</span>}
                {seg && seg.distanceMeters > 0 && (
                  <span className="opacity-80">({Math.round(seg.distanceMeters)}m)</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, Math.round((z + 0.35) * 100) / 100))}
            className="cursor-pointer rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:bg-gray-50"
            title="Aproximar"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.35) * 100) / 100))}
            className="cursor-pointer rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:bg-gray-50"
            title="Afastar"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="cursor-pointer rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:bg-gray-50"
              title="Resetar zoom"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="cursor-pointer rounded-lg border border-gray-200 bg-white p-1.5 text-gray-600 hover:bg-gray-50"
            title={expanded ? "Reduzir mapa" : "Expandir mapa"}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Canvas SVG da Planta + Rota + PIN + Ícone Pessoa */}
      <div className="relative overflow-hidden rounded-2xl border border-gray-200 bg-slate-50">
        <svg
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          className={`w-full select-none transition-all ${expanded ? "h-[68vh]" : "h-64 sm:h-72"}`}
        >
          <defs>
            <style>{`
              @keyframes wfDash {
                to { stroke-dashoffset: -32; }
              }
              .wf-route-anim {
                animation: wfDash 1.1s linear infinite;
              }
            `}</style>
          </defs>

          <image
            href={activeFloor.svg_url}
            x={0}
            y={0}
            width={activeFloor.width_px}
            height={activeFloor.height_px}
            preserveAspectRatio="xMidYMid meet"
          />

          {/* Corredores caminháveis sutis */}
          {floorEdges.map((e) => {
            const a = nodeById.get(e.from_node_id);
            const b = nodeById.get(e.to_node_id);
            if (!a || !b) return null;
            return (
              <line
                key={e.id}
                x1={a.pos_x}
                y1={a.pos_y}
                x2={b.pos_x}
                y2={b.pos_y}
                stroke="#cbd5e1"
                strokeWidth={5}
                strokeLinecap="round"
                opacity={0.45}
              />
            );
          })}

          {/* Traçado da menor rota animada */}
          {routeFloorLines.map(({ a, b }, idx) => (
            <g key={`rt-${idx}`}>
              <line
                x1={a.pos_x}
                y1={a.pos_y}
                x2={b.pos_x}
                y2={b.pos_y}
                stroke="#ffffff"
                strokeWidth={13}
                strokeLinecap="round"
                opacity={0.9}
              />
              <line
                x1={a.pos_x}
                y1={a.pos_y}
                x2={b.pos_x}
                y2={b.pos_y}
                stroke={accentColor || primaryColor}
                strokeWidth={8}
                strokeDasharray="10,6"
                strokeLinecap="round"
                className="wf-route-anim"
              />
            </g>
          ))}

          {/* Pontos de transição vertical (Elevador / Escada Rolante) */}
          {transitionNodesOnFloor.map((tn) => (
            <g key={`tr-${tn.id}`}>
              <circle
                cx={tn.pos_x}
                cy={tn.pos_y}
                r={17}
                fill="#fef3c7"
                stroke="#f59e0b"
                strokeWidth={3}
              />
              <text
                x={tn.pos_x}
                y={tn.pos_y + 5}
                textAnchor="middle"
                fontSize={14}
              >
                {tn.node_type === "elevator" ? "🛗" : "↗️"}
              </text>
              <text
                x={tn.pos_x}
                y={tn.pos_y + 31}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill="#92400e"
                stroke="#ffffff"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {tn.label}
              </text>
            </g>
          ))}

          {/* Ícone de PESSOA (Você está aqui) */}
          {originNode && originNode.floor_id === activeFloor.id && (
            <g>
              <circle cx={originNode.pos_x} cy={originNode.pos_y} r={26} fill="#10b981" opacity={0.22}>
                <animate attributeName="r" values="18;30;18" dur="2s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.35;0.05;0.35" dur="2s" repeatCount="indefinite" />
              </circle>
              <circle
                cx={originNode.pos_x}
                cy={originNode.pos_y}
                r={16}
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth={3.5}
              />
              {/* Ícone minimalista de pessoa em SVG */}
              <circle cx={originNode.pos_x} cy={originNode.pos_y - 4.5} r={3.5} fill="#ffffff" />
              <path
                d={`M ${originNode.pos_x - 6} ${originNode.pos_y + 7} C ${originNode.pos_x - 6} ${originNode.pos_y + 1.5}, ${originNode.pos_x + 6} ${originNode.pos_y + 1.5}, ${originNode.pos_x + 6} ${originNode.pos_y + 7}`}
                fill="#ffffff"
              />
              <rect
                x={originNode.pos_x - 52}
                y={originNode.pos_y - 40}
                width={104}
                height={19}
                rx={9}
                fill="#065f46"
              />
              <text
                x={originNode.pos_x}
                y={originNode.pos_y - 27}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill="#ffffff"
              >
                Você está aqui
              </text>
            </g>
          )}

          {/* PIN DESTACADO DA LOJA */}
          {destNode && destNode.floor_id === activeFloor.id && (
            <g>
              <circle cx={destNode.pos_x} cy={destNode.pos_y} r={24} fill={primaryColor} opacity={0.18}>
                <animate attributeName="r" values="16;28;16" dur="2.2s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.3;0.05;0.3" dur="2.2s" repeatCount="indefinite" />
              </circle>
              {/* Pin em formato gota apontando exatamente para a loja */}
              <path
                d={`M ${destNode.pos_x} ${destNode.pos_y} C ${destNode.pos_x - 16} ${destNode.pos_y - 16}, ${destNode.pos_x - 16} ${destNode.pos_y - 36}, ${destNode.pos_x} ${destNode.pos_y - 36} C ${destNode.pos_x + 16} ${destNode.pos_y - 36}, ${destNode.pos_x + 16} ${destNode.pos_y - 16}, ${destNode.pos_x} ${destNode.pos_y} Z`}
                fill={primaryColor}
                stroke="#ffffff"
                strokeWidth={3}
              />
              <circle cx={destNode.pos_x} cy={destNode.pos_y - 24} r={5.5} fill="#ffffff" />
              <text
                x={destNode.pos_x}
                y={destNode.pos_y + 18}
                textAnchor="middle"
                fontSize={12}
                fontWeight={800}
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {destinationLabel}
              </text>
            </g>
          )}
        </svg>

        {/* Legenda compacta */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white/95 px-3 py-1.5 text-[11px] text-gray-600">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Você está aqui
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: primaryColor }} /> Loja destino
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1 w-4 rounded-full" style={{ backgroundColor: accentColor || primaryColor }} /> Menor rota
            </span>
          </div>
          {route?.found && route.floorSegments.length > 1 && (
            <span className="font-semibold text-amber-700">
              Rota em {route.floorSegments.length} pisos — clique nos pisos acima
            </span>
          )}
        </div>
      </div>
    </div>
  );

  if (expanded) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col justify-center bg-black/70 p-4 backdrop-blur-xs">
        <div className="mx-auto w-full max-w-5xl rounded-2xl bg-white p-4 shadow-2xl">
          {mapContent}
        </div>
      </div>
    );
  }

  return mapContent;
}
