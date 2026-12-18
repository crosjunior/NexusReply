"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Hand,
  Link2,
  MousePointer2,
  Navigation,
  Plus,
  RotateCcw,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  calculateEuclideanMeters,
  findShortestPath,
  validateGraph,
} from "@/lib/wayfinding/engine";
import {
  NODE_TYPE_META,
  type EdgeTransitionType,
  type GraphValidationReport,
  type MapNodeType,
  type WayfindingEdge,
  type WayfindingFloor,
  type WayfindingNode,
  type WayfindingStore,
} from "@/lib/wayfinding/types";
import { Badge, Btn, inputCls, Label } from "@/components/cms-v2/ui";

type EditorTool = "select" | "pan" | "add_node" | "connect";

interface Props {
  siteSlug: string;
  canWrite: boolean;
  floors: WayfindingFloor[];
  nodes: WayfindingNode[];
  edges: WayfindingEdge[];
  stores: WayfindingStore[];
  onCreateNode: (payload: {
    floor_id: string;
    node_type: MapNodeType;
    label: string;
    pos_x: number;
    pos_y: number;
    qr_slug?: string | null;
  }) => Promise<void>;
  onUpdateNode: (
    id: string,
    patch: Partial<Pick<WayfindingNode, "label" | "node_type" | "pos_x" | "pos_y" | "qr_slug">>,
  ) => Promise<void>;
  onDeleteNode: (id: string) => Promise<void>;
  onCreateEdge: (payload: {
    from_node_id: string;
    to_node_id: string;
    distance_weight: number;
    is_accessible: boolean;
    is_bidirectional: boolean;
    transition_type: EdgeTransitionType;
  }) => Promise<void>;
  onUpdateEdge: (
    id: string,
    patch: Partial<Pick<WayfindingEdge, "distance_weight" | "is_accessible" | "is_bidirectional" | "transition_type">>,
  ) => Promise<void>;
  onDeleteEdge: (id: string) => Promise<void>;
}

const NODE_TYPES: MapNodeType[] = [
  "corridor",
  "store",
  "totem",
  "qr_point",
  "elevator",
  "escalator",
  "stairs",
  "entrance",
];

export function WayfindingCanvasEditor({
  canWrite,
  floors,
  nodes,
  edges,
  stores,
  onCreateNode,
  onUpdateNode,
  onDeleteNode,
  onCreateEdge,
  onUpdateEdge,
  onDeleteEdge,
}: Props) {
  const [activeFloorId, setActiveFloorId] = useState<string>(floors[0]?.id ?? "");
  const [tool, setTool] = useState<EditorTool>("select");
  const [newNodeType, setNewNodeType] = useState<MapNodeType>("corridor");
  const [newEdgeAccessible, setNewEdgeAccessible] = useState(true);
  const [newEdgeBidirectional, setNewEdgeBidirectional] = useState(true);

  // Zoom & Pan
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Seleção / Conexão / Arraste de nó
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [draggingNode, setDraggingNode] = useState<{ id: string; x: number; y: number } | null>(null);

  // Conexão entre pisos
  const [crossFromId, setCrossFromId] = useState<string>("");
  const [crossToId, setCrossToId] = useState<string>("");
  const [crossTransition, setCrossTransition] = useState<EdgeTransitionType>("elevator");
  const [crossWeight, setCrossWeight] = useState<string>("12");

  // Validação e teste de rota
  const [validation, setValidation] = useState<GraphValidationReport | null>(null);
  const [simOriginId, setSimOriginId] = useState<string>("");
  const [simDestId, setSimDestId] = useState<string>("");
  const [simAccessible, setSimAccessible] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === activeFloorId) ?? floors[0] ?? null,
    [floors, activeFloorId],
  );

  const floorById = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const floorNodes = useMemo(
    () => (activeFloor ? nodes.filter((n) => n.floor_id === activeFloor.id) : []),
    [nodes, activeFloor],
  );

  const floorEdges = useMemo(() => {
    if (!activeFloor) return [];
    return edges.filter((e) => {
      const a = nodeById.get(e.from_node_id);
      const b = nodeById.get(e.to_node_id);
      return a && b && a.floor_id === activeFloor.id && b.floor_id === activeFloor.id;
    });
  }, [edges, nodeById, activeFloor]);

  const crossFloorEdges = useMemo(
    () =>
      edges.filter((e) => {
        const a = nodeById.get(e.from_node_id);
        const b = nodeById.get(e.to_node_id);
        return a && b && a.floor_id !== b.floor_id;
      }),
    [edges, nodeById],
  );

  const verticalNodes = useMemo(
    () =>
      nodes.filter(
        (n) => n.node_type === "elevator" || n.node_type === "escalator" || n.node_type === "stairs",
      ),
    [nodes],
  );

  const simRoute = useMemo(() => {
    if (!simOriginId || !simDestId || simOriginId === simDestId) return null;
    return findShortestPath({ floors, nodes, edges }, simOriginId, simDestId, {
      requireAccessible: simAccessible,
    });
  }, [floors, nodes, edges, simOriginId, simDestId, simAccessible]);

  const issueNodeIds = useMemo(() => {
    const map = new Map<string, "error" | "warning">();
    for (const issue of validation?.issues ?? []) {
      if (issue.nodeId) {
        const prev = map.get(issue.nodeId);
        if (prev !== "error") map.set(issue.nodeId, issue.severity);
      }
    }
    return map;
  }, [validation]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;
  const selectedEdge = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) ?? null : null;

  const clientToSvgCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg || !activeFloor) return null;
    const rect = svg.getBoundingClientRect();
    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    const vbW = activeFloor.width_px / zoom;
    const vbH = activeFloor.height_px / zoom;
    const vbX = pan.x + (activeFloor.width_px - vbW) / 2;
    const vbY = pan.y + (activeFloor.height_px - vbH) / 2;
    return {
      x: Math.round(Math.max(0, Math.min(activeFloor.width_px, vbX + relX * vbW))),
      y: Math.round(Math.max(0, Math.min(activeFloor.height_px, vbY + relY * vbH))),
    };
  };

  const handleSvgClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (!activeFloor) return;
    if (tool === "add_node" && canWrite) {
      const pt = clientToSvgCoords(e.clientX, e.clientY);
      if (!pt) return;
      const countOfType = floorNodes.filter((n) => n.node_type === newNodeType).length + 1;
      const defaultLabel = `${NODE_TYPE_META[newNodeType].shortLabel} ${countOfType}`;
      await onCreateNode({
        floor_id: activeFloor.id,
        node_type: newNodeType,
        label: defaultLabel,
        pos_x: pt.x,
        pos_y: pt.y,
      });
    } else if (tool === "select") {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (tool === "pan" || e.button === 1) {
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (panDragRef.current && activeFloor && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const dx = ((e.clientX - panDragRef.current.startX) / rect.width) * (activeFloor.width_px / zoom);
      const dy = ((e.clientY - panDragRef.current.startY) / rect.height) * (activeFloor.height_px / zoom);
      setPan({
        x: panDragRef.current.origX - dx,
        y: panDragRef.current.origY - dy,
      });
      return;
    }

    if (draggingNode && canWrite) {
      const pt = clientToSvgCoords(e.clientX, e.clientY);
      if (pt) setDraggingNode({ id: draggingNode.id, x: pt.x, y: pt.y });
    }
  };

  const handleSvgMouseUp = async () => {
    if (panDragRef.current) {
      panDragRef.current = null;
    }
    if (draggingNode && canWrite) {
      const moved = draggingNode;
      setDraggingNode(null);
      const orig = nodeById.get(moved.id);
      if (orig && (Math.abs(orig.pos_x - moved.x) > 2 || Math.abs(orig.pos_y - moved.y) > 2)) {
        await onUpdateNode(moved.id, { pos_x: moved.x, pos_y: moved.y });
      }
    }
  };

  const handleNodeClick = async (e: React.MouseEvent, node: WayfindingNode) => {
    e.stopPropagation();
    if (tool === "connect" && canWrite) {
      if (!connectFromId) {
        setConnectFromId(node.id);
        setSelectedNodeId(node.id);
        return;
      }
      if (connectFromId === node.id) {
        setConnectFromId(null);
        return;
      }
      const fromNode = nodeById.get(connectFromId);
      if (!fromNode) {
        setConnectFromId(null);
        return;
      }
      const alreadyExists = edges.some(
        (ed) =>
          (ed.from_node_id === fromNode.id && ed.to_node_id === node.id) ||
          (ed.is_bidirectional && ed.from_node_id === node.id && ed.to_node_id === fromNode.id),
      );
      if (!alreadyExists) {
        const floor = floorById.get(node.floor_id);
        const weight =
          fromNode.floor_id === node.floor_id
            ? calculateEuclideanMeters(fromNode, node, floor?.meters_per_px ?? 0.1)
            : 12;
        await onCreateEdge({
          from_node_id: fromNode.id,
          to_node_id: node.id,
          distance_weight: weight,
          is_accessible: newEdgeAccessible,
          is_bidirectional: newEdgeBidirectional,
          transition_type: fromNode.floor_id === node.floor_id ? "walk" : "elevator",
        });
      }
      setConnectFromId(null);
      return;
    }

    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  };

  const handleRunValidation = () => {
    const report = validateGraph(nodes, edges, stores, floors);
    setValidation(report);
  };

  const handleCreateCrossFloor = async () => {
    if (!crossFromId || !crossToId || crossFromId === crossToId) return;
    const isAcc = crossTransition === "elevator";
    await onCreateEdge({
      from_node_id: crossFromId,
      to_node_id: crossToId,
      distance_weight: Math.max(1, Number(crossWeight) || 12),
      is_accessible: isAcc,
      is_bidirectional: true,
      transition_type: crossTransition,
    });
    setCrossFromId("");
    setCrossToId("");
  };

  if (!activeFloor) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">
        Cadastre ao menos um piso com planta SVG na aba <strong>Pisos &amp; Plantas</strong> para abrir o editor visual.
      </div>
    );
  }

  const vbW = activeFloor.width_px / zoom;
  const vbH = activeFloor.height_px / zoom;
  const vbX = pan.x + (activeFloor.width_px - vbW) / 2;
  const vbY = pan.y + (activeFloor.height_px - vbH) / 2;

  return (
    <div className="space-y-4">
      {/* Barra superior: Seletor de Piso + Ferramentas + Validar Mapa */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center gap-1.5">
          {floors.map((fl) => (
            <button
              key={fl.id}
              type="button"
              onClick={() => {
                setActiveFloorId(fl.id);
                setConnectFromId(null);
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeFloor.id === fl.id
                  ? "bg-brand-500 text-white shadow-xs"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
              }`}
            >
              {fl.name} ({nodes.filter((n) => n.floor_id === fl.id).length})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["select", "Selecionar / Arrastar", MousePointer2],
              ["pan", "Mover Mapa", Hand],
              ["add_node", "Adicionar Nó", Plus],
              ["connect", "Conectar Pontos", Link2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              disabled={!canWrite && (id === "add_node" || id === "connect")}
              onClick={() => {
                setTool(id);
                setConnectFromId(null);
              }}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                tool === id
                  ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                  : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}

          <div className="mx-1 h-5 w-px bg-gray-200 dark:bg-gray-700" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.5, Math.round((z + 0.25) * 100) / 100))}
            className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"
            title="Aumentar zoom"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <span className="min-w-10 text-center text-xs font-medium text-gray-500">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
            className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"
            title="Reduzir zoom"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="cursor-pointer rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-50"
            title="Resetar visualização"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <Btn size="sm" variant="outline" onClick={handleRunValidation}>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Validar Mapa
          </Btn>
        </div>
      </div>

      {/* Sub-barra contextual da ferramenta ativa */}
      {tool === "add_node" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2 text-xs">
          <span className="font-semibold text-brand-700">Tipo do próximo ponto (clique na planta):</span>
          {NODE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setNewNodeType(t)}
              className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition ${
                newNodeType === t
                  ? "bg-brand-600 text-white"
                  : "border border-brand-200 bg-white text-gray-700 hover:bg-brand-50"
              }`}
            >
              {NODE_TYPE_META[t].icon} {NODE_TYPE_META[t].shortLabel}
            </button>
          ))}
        </div>
      )}

      {tool === "connect" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
          <span>
            {connectFromId
              ? `Origem selecionada: "${nodeById.get(connectFromId)?.label}". Agora clique no ponto de destino para criar a conexão.`
              : "Clique no primeiro ponto e depois no segundo ponto para ligar um corredor (peso calculado automaticamente em metros)."}
          </span>
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={newEdgeAccessible}
                onChange={(e) => setNewEdgeAccessible(e.target.checked)}
              />
              ♿ Acessível
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={newEdgeBidirectional}
                onChange={(e) => setNewEdgeBidirectional(e.target.checked)}
              />
              Mão dupla
            </label>
          </div>
        </div>
      )}

      {/* Área Principal: Canvas + Inspetor Lateral */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="relative overflow-hidden rounded-2xl border border-gray-200 bg-slate-50 shadow-inner">
            <svg
              ref={svgRef}
              viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
              onClick={handleSvgClick}
              onMouseDown={handleSvgMouseDown}
              onMouseMove={handleSvgMouseMove}
              onMouseUp={handleSvgMouseUp}
              onMouseLeave={handleSvgMouseUp}
              className={`h-[520px] w-full select-none ${
                tool === "pan"
                  ? "cursor-grab active:cursor-grabbing"
                  : tool === "add_node"
                    ? "cursor-crosshair"
                    : "cursor-default"
              }`}
            >
              {/* Planta SVG de fundo */}
              <image
                href={activeFloor.svg_url}
                x={0}
                y={0}
                width={activeFloor.width_px}
                height={activeFloor.height_px}
                preserveAspectRatio="xMidYMid meet"
              />

              {/* Arestas do piso */}
              {floorEdges.map((edge) => {
                const a = nodeById.get(edge.from_node_id);
                const b = nodeById.get(edge.to_node_id);
                if (!a || !b) return null;
                const ax = draggingNode?.id === a.id ? draggingNode.x : a.pos_x;
                const ay = draggingNode?.id === a.id ? draggingNode.y : a.pos_y;
                const bx = draggingNode?.id === b.id ? draggingNode.x : b.pos_x;
                const by = draggingNode?.id === b.id ? draggingNode.y : b.pos_y;
                const isSel = selectedEdgeId === edge.id;
                const mx = (ax + bx) / 2;
                const my = (ay + by) / 2;

                return (
                  <g
                    key={edge.id}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdgeId(edge.id);
                      setSelectedNodeId(null);
                    }}
                    className="cursor-pointer"
                  >
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke="transparent"
                      strokeWidth={16}
                    />
                    <line
                      x1={ax}
                      y1={ay}
                      x2={bx}
                      y2={by}
                      stroke={isSel ? "#2563eb" : edge.is_accessible ? "#0ea5e9" : "#f59e0b"}
                      strokeWidth={isSel ? 6 : 4}
                      strokeDasharray={edge.is_accessible ? undefined : "7,5"}
                      strokeLinecap="round"
                      opacity={0.85}
                    />
                    <rect
                      x={mx - 18}
                      y={my - 9}
                      width={36}
                      height={16}
                      rx={6}
                      fill="#ffffff"
                      stroke={isSel ? "#2563eb" : "#cbd5e1"}
                      strokeWidth={1}
                    />
                    <text
                      x={mx}
                      y={my + 3}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fill="#334155"
                    >
                      {Math.round(edge.distance_weight)}m
                    </text>
                  </g>
                );
              })}

              {/* Rota simulada sobre o piso */}
              {simRoute?.found &&
                simRoute.nodes.map((n, i) => {
                  const next = simRoute.nodes[i + 1];
                  if (!next || n.floor_id !== activeFloor.id || next.floor_id !== activeFloor.id) {
                    return null;
                  }
                  return (
                    <line
                      key={`sim-${n.id}-${next.id}`}
                      x1={n.pos_x}
                      y1={n.pos_y}
                      x2={next.pos_x}
                      y2={next.pos_y}
                      stroke="#10b981"
                      strokeWidth={8}
                      strokeDasharray="10,6"
                      strokeLinecap="round"
                      pointerEvents="none"
                    />
                  );
                })}

              {/* Nós do piso */}
              {floorNodes.map((node) => {
                const meta = NODE_TYPE_META[node.node_type];
                const nx = draggingNode?.id === node.id ? draggingNode.x : node.pos_x;
                const ny = draggingNode?.id === node.id ? draggingNode.y : node.pos_y;
                const isSel = selectedNodeId === node.id || connectFromId === node.id;
                const issueSev = issueNodeIds.get(node.id);
                const radius = node.node_type === "corridor" ? 8 : 13;

                return (
                  <g
                    key={node.id}
                    onClick={(ev) => handleNodeClick(ev, node)}
                    onMouseDown={(ev) => {
                      if (tool === "select" && canWrite && ev.button === 0) {
                        ev.stopPropagation();
                        setDraggingNode({ id: node.id, x: node.pos_x, y: node.pos_y });
                        setSelectedNodeId(node.id);
                        setSelectedEdgeId(null);
                      }
                    }}
                    className="cursor-pointer"
                  >
                    {issueSev && (
                      <circle
                        cx={nx}
                        cy={ny}
                        r={radius + 8}
                        fill="none"
                        stroke={issueSev === "error" ? "#ef4444" : "#f59e0b"}
                        strokeWidth={3}
                        strokeDasharray="4,3"
                      />
                    )}
                    {isSel && (
                      <circle
                        cx={nx}
                        cy={ny}
                        r={radius + 5}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth={2.5}
                      />
                    )}
                    <circle
                      cx={nx}
                      cy={ny}
                      r={radius}
                      fill={meta.color}
                      stroke="#ffffff"
                      strokeWidth={2.5}
                    />
                    {node.node_type !== "corridor" && (
                      <text
                        x={nx}
                        y={ny + 4}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#ffffff"
                        pointerEvents="none"
                      >
                        {meta.icon}
                      </text>
                    )}
                    {(node.node_type !== "corridor" || isSel) && (
                      <text
                        x={nx}
                        y={ny - radius - 6}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        fill="#0f172a"
                        stroke="#ffffff"
                        strokeWidth={3}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {node.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white/95 px-3 py-2 text-[11px] text-gray-500">
              <span>
                Escala: <strong>{activeFloor.meters_per_px} m/px</strong> · {floorNodes.length} nó(s) ·{" "}
                {floorEdges.length} conexão(ões) neste piso
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {NODE_TYPES.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: NODE_TYPE_META[t].color }} />
                    {NODE_TYPE_META[t].shortLabel}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Resultado da Validação do Grafo */}
          {validation && (
            <div
              className={`mt-4 rounded-2xl border p-4 ${
                validation.valid
                  ? "border-emerald-200 bg-emerald-50/70"
                  : "border-red-200 bg-red-50/70"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {validation.valid ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-red-600" />
                  )}
                  <strong className="text-sm text-gray-900">
                    {validation.valid
                      ? "Mapa validado com sucesso! Todas as lojas ativas possuem rota válida."
                      : `${validation.summary.errors} erro(s) e ${validation.summary.warnings} alerta(s) encontrados no grafo`}
                  </strong>
                </div>
                <span className="text-xs text-gray-600">
                  Lojas alcançáveis: {validation.summary.reachableStores}/{validation.summary.totalStores}
                </span>
              </div>

              {validation.issues.length > 0 && (
                <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                  {validation.issues.map((iss) => (
                    <li
                      key={iss.id}
                      onClick={() => {
                        if (iss.floorId) setActiveFloorId(iss.floorId);
                        if (iss.nodeId) setSelectedNodeId(iss.nodeId);
                      }}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-white/90 px-3 py-2 hover:bg-white"
                    >
                      <span className="text-gray-800">{iss.message}</span>
                      <Badge color={iss.severity === "error" ? "error" : "warning"}>
                        {iss.severity === "error" ? "Erro" : "Alerta"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Painel Lateral Direito: Propriedades + Transição Multi-piso + Simulador */}
        <div className="space-y-4 lg:col-span-4">
          {/* Inspetor de Nó Selecionado */}
          {selectedNode && (
            <NodeInspectorCard
              key={selectedNode.id}
              node={selectedNode}
              canWrite={canWrite}
              onSave={(patch) => onUpdateNode(selectedNode.id, patch)}
              onDelete={async () => {
                await onDeleteNode(selectedNode.id);
                setSelectedNodeId(null);
              }}
            />
          )}

          {/* Inspetor de Aresta Selecionada */}
          {selectedEdge && (
            <EdgeInspectorCard
              key={selectedEdge.id}
              edge={selectedEdge}
              fromLabel={nodeById.get(selectedEdge.from_node_id)?.label ?? "Origem"}
              toLabel={nodeById.get(selectedEdge.to_node_id)?.label ?? "Destino"}
              canWrite={canWrite}
              onSave={(patch) => onUpdateEdge(selectedEdge.id, patch)}
              onDelete={async () => {
                await onDeleteEdge(selectedEdge.id);
                setSelectedEdgeId(null);
              }}
            />
          )}

          {/* Conexões Entre Pisos (Elevadores / Escadas) */}
          <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
            <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-white/90">
              <GitBranch className="h-4 w-4 text-purple-600" />
              Conexões Entre Pisos ({crossFloorEdges.length})
            </h4>
            <p className="mb-3 text-xs text-gray-500">
              Conecte elevadores, escadas rolantes ou escadas de pisos diferentes para habilitar rotas multi-andar.
            </p>
            <div className="space-y-2">
              <select
                value={crossFromId}
                onChange={(e) => setCrossFromId(e.target.value)}
                className={inputCls}
              >
                <option value="">Ponto no piso de saída...</option>
                {verticalNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    [{floorById.get(n.floor_id)?.name}] {n.label}
                  </option>
                ))}
              </select>
              <select
                value={crossToId}
                onChange={(e) => setCrossToId(e.target.value)}
                className={inputCls}
              >
                <option value="">Ponto no piso de chegada...</option>
                {verticalNodes
                  .filter((n) => n.id !== crossFromId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      [{floorById.get(n.floor_id)?.name}] {n.label}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={crossTransition}
                  onChange={(e) => setCrossTransition(e.target.value as EdgeTransitionType)}
                  className={inputCls}
                >
                  <option value="elevator">🛗 Elevador (Acessível)</option>
                  <option value="escalator">↗️ Escada Rolante</option>
                  <option value="stairs">🪜 Escada</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={crossWeight}
                  onChange={(e) => setCrossWeight(e.target.value)}
                  className={inputCls}
                  placeholder="Peso (m)"
                />
              </div>
              <Btn
                size="sm"
                className="w-full"
                disabled={!canWrite || !crossFromId || !crossToId}
                onClick={handleCreateCrossFloor}
              >
                Conectar Pisos
              </Btn>
            </div>

            {crossFloorEdges.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-gray-100 pt-2 text-xs">
                {crossFloorEdges.map((e) => {
                  const a = nodeById.get(e.from_node_id);
                  const b = nodeById.get(e.to_node_id);
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5"
                    >
                      <span className="truncate text-gray-700">
                        {e.is_accessible ? "♿ " : ""}
                        {a?.label} ↔ {b?.label}
                      </span>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => onDeleteEdge(e.id)}
                          className="cursor-pointer text-red-500 hover:text-red-700"
                          title="Remover conexão"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Simulador Rápido de Rota */}
          <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
            <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-white/90">
              <Navigation className="h-4 w-4 text-emerald-600" />
              Testar Menor Rota (A*)
            </h4>
            <div className="space-y-2">
              <select
                value={simOriginId}
                onChange={(e) => setSimOriginId(e.target.value)}
                className={inputCls}
              >
                <option value="">Origem (Totem / QR / Entrada)...</option>
                {nodes
                  .filter((n) => n.node_type !== "corridor")
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      [{floorById.get(n.floor_id)?.name}] {n.label}
                    </option>
                  ))}
              </select>
              <select
                value={simDestId}
                onChange={(e) => setSimDestId(e.target.value)}
                className={inputCls}
              >
                <option value="">Destino (Loja)...</option>
                {nodes
                  .filter((n) => n.node_type === "store")
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      [{floorById.get(n.floor_id)?.name}] {n.label}
                    </option>
                  ))}
              </select>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={simAccessible}
                  onChange={(e) => setSimAccessible(e.target.checked)}
                />
                ♿ Exigir rota acessível (Elevador)
              </label>
            </div>

            {simRoute && (
              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
                {simRoute.found ? (
                  <>
                    <div className="mb-2 flex items-center justify-between font-semibold text-emerald-700">
                      <span>{simRoute.totalDistanceMeters}m</span>
                      <span>{simRoute.estimatedWalkLabel}</span>
                    </div>
                    <ol className="space-y-1 text-gray-700">
                      {simRoute.steps.map((s) => (
                        <li key={s.index}>
                          {s.index + 1}. {s.instruction}
                        </li>
                      ))}
                    </ol>
                  </>
                ) : (
                  <p className="font-medium text-red-600">
                    Nenhuma rota encontrada entre esses pontos
                    {simRoute.nonAccessibleFallbackExists
                      ? " (desmarque Rota Acessível para testar via escada rolante)."
                      : "."}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NodeInspectorCard({
  node,
  canWrite,
  onSave,
  onDelete,
}: {
  node: WayfindingNode;
  canWrite: boolean;
  onSave: (patch: Partial<Pick<WayfindingNode, "label" | "node_type" | "qr_slug">>) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [label, setLabel] = useState(node.label);
  const [nodeType, setNodeType] = useState<MapNodeType>(node.node_type);
  const [qrSlug, setQrSlug] = useState(node.qr_slug ?? "");
  const [saving, setSaving] = useState(false);

  return (
    <div className="rounded-2xl border border-brand-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-sm font-semibold text-gray-800">Editar Ponto Selecionado</h4>
        <Badge color="blue">
          x:{Math.round(node.pos_x)} y:{Math.round(node.pos_y)}
        </Badge>
      </div>
      <div className="space-y-2.5">
        <div>
          <Label>Rótulo</Label>
          <input value={label} onChange={(e) => setLabel(e.target.value)} className={inputCls} />
        </div>
        <div>
          <Label>Tipo</Label>
          <select
            value={nodeType}
            onChange={(e) => setNodeType(e.target.value as MapNodeType)}
            className={inputCls}
          >
            {NODE_TYPES.map((t) => (
              <option key={t} value={t}>
                {NODE_TYPE_META[t].icon} {NODE_TYPE_META[t].label}
              </option>
            ))}
          </select>
        </div>
        {(nodeType === "totem" || nodeType === "qr_point" || nodeType === "entrance") && (
          <div>
            <Label>QR Slug (URL pública ?origem=)</Label>
            <input
              value={qrSlug}
              onChange={(e) => setQrSlug(e.target.value)}
              placeholder="ex: totem-entrada-norte"
              className={inputCls}
            />
          </div>
        )}
        {canWrite && (
          <div className="flex gap-2 pt-1">
            <Btn
              size="sm"
              className="flex-1"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({ label, node_type: nodeType, qr_slug: qrSlug || null });
                } finally {
                  setSaving(false);
                }
              }}
            >
              Salvar
            </Btn>
            <Btn size="sm" variant="danger" onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5" />
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}

function EdgeInspectorCard({
  edge,
  fromLabel,
  toLabel,
  canWrite,
  onSave,
  onDelete,
}: {
  edge: WayfindingEdge;
  fromLabel: string;
  toLabel: string;
  canWrite: boolean;
  onSave: (patch: Partial<Pick<WayfindingEdge, "distance_weight" | "is_accessible" | "is_bidirectional">>) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [weight, setWeight] = useState(String(edge.distance_weight));
  const [accessible, setAccessible] = useState(edge.is_accessible);
  const [bidirectional, setBidirectional] = useState(edge.is_bidirectional);
  const [saving, setSaving] = useState(false);

  return (
    <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-xs">
      <h4 className="mb-1 text-sm font-semibold text-gray-800">Conexão Selecionada</h4>
      <p className="mb-3 text-xs text-gray-500">
        {fromLabel} ↔ {toLabel}
      </p>
      <div className="space-y-2.5">
        <div>
          <Label>Distância / Peso (metros)</Label>
          <input
            type="number"
            step="0.5"
            min="0.5"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            className={inputCls}
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
          <input
            type="checkbox"
            checked={accessible}
            onChange={(e) => setAccessible(e.target.checked)}
          />
          ♿ Trecho acessível (cadeirantes / carrinhos)
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
          <input
            type="checkbox"
            checked={bidirectional}
            onChange={(e) => setBidirectional(e.target.checked)}
          />
          Sentido bidirecional (ida e volta)
        </label>
        {canWrite && (
          <div className="flex gap-2 pt-1">
            <Btn
              size="sm"
              className="flex-1"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({
                    distance_weight: Math.max(0.5, Number(weight) || 1),
                    is_accessible: accessible,
                    is_bidirectional: bidirectional,
                  });
                } finally {
                  setSaving(false);
                }
              }}
            >
              Salvar
            </Btn>
            <Btn size="sm" variant="danger" onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5" />
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}
