"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import QRCode from "qrcode";
import type { PublicWayfindingPayload, WayfindingTotem } from "@/lib/wayfinding/types";
import { normalizeSearchText } from "@/lib/wayfinding/engine";
import {
  buildNormalized3DModel,
  compute3DRoute,
  resolveActiveTotemSlides,
  resolveCategoryColor,
  type NormalizedFloor3D,
  type NormalizedOrigin3D,
  type NormalizedStore3D,
  type Route3DResult,
} from "@/lib/wayfinding/plan3d";
import "./map3d-viewer.css";

export interface Map3DWayfindingViewerProps {
  payload: PublicWayfindingPayload;
  initialOriginSlug?: string | null;
  initialDestination?: string | null;
  initialQuery?: string | null;
  initialDevice?: "mobile" | "totem" | "web";
  initialTotemId?: string | null;
  initialTotemCode?: string | null;
}

type CameraPreset = "iso" | "top" | "full" | "walk";

interface CameraAnim {
  t: number;
  ms: number;
  p0: THREE.Vector3;
  t0: THREE.Vector3;
  pos: THREE.Vector3;
  tgt: THREE.Vector3;
}

function makeSpriteLabel(title: string, subtitle = "", scale = 1): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = "700 44px Outfit, system-ui, sans-serif";
    ctx.textAlign = "center";
    const textW = Math.min(496, ctx.measureText(title).width + 44);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    const rx = (512 - textW) / 2;
    const rh = subtitle ? 78 : 64;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(rx, 8, textW, rh, 18);
    } else {
      ctx.rect(rx, 8, textW, rh);
    }
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(title.slice(0, 26), 256, 56);
    if (subtitle) {
      ctx.font = "500 26px system-ui, sans-serif";
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(subtitle.slice(0, 32), 256, 84);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }),
  );
  sprite.scale.set(16 * scale, 4 * scale, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function makeFallbackFloorCanvas(width: number, height: number, floorName: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = Math.max(512, Math.round((1024 * height) / Math.max(width, 1)));
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#dbe3ef";
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = 0; x <= c.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, c.height);
      ctx.stroke();
    }
    for (let y = 0; y <= c.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(c.width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, c.width - 48, c.height - 48);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 28px Outfit, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(floorName, c.width / 2, c.height - 42);
  }
  return c;
}

const FEEDBACK_TAGS = [
  "Rápido e fácil",
  "Rota muito precisa",
  "Visualização 3D excelente",
  "Faltou uma loja",
  "Dificuldade na busca",
];

export default function Map3DWayfindingViewer({
  payload,
  initialOriginSlug,
  initialDestination,
  initialQuery,
  initialDevice = "web",
  initialTotemId,
  initialTotemCode,
}: Map3DWayfindingViewerProps) {
  const model = useMemo(() => buildNormalized3DModel(payload), [payload]);

  // Resolve o totem ativo (priorizando `totem_id` UUID enviado no link do totem)
  const activeTotem: WayfindingTotem | null = useMemo(() => {
    if (initialTotemId) {
      const byId = payload.totems.find((t) => t.id === initialTotemId);
      if (byId) return byId;
    }
    if (initialTotemCode) {
      const low = initialTotemCode.trim().toLowerCase();
      const byCode = payload.totems.find(
        (t) => t.code.toLowerCase() === low || t.id.toLowerCase() === low,
      );
      if (byCode) return byCode;
    }
    return null;
  }, [payload.totems, initialTotemId, initialTotemCode]);

  const isTotemMode = initialDevice === "totem" || Boolean(activeTotem);

  // Estados de interface
  const [activeFloorId, setActiveFloorId] = useState<string>(model.defaultFloorId);
  const [searchQuery, setSearchQuery] = useState<string>(initialQuery ?? "");
  const [groupMode, setGroupMode] = useState<"f" | "c">("f");
  const [activeChip, setActiveChip] = useState<string>("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [selectedStore, setSelectedStore] = useState<NormalizedStore3D | null>(null);
  const [activeOrigin, setActiveOrigin] = useState<NormalizedOrigin3D | null>(null);
  const [activeRoute, setActiveRoute] = useState<Route3DResult | null>(null);
  const [requireAccessible, setRequireAccessible] = useState(false);

  // Controles de câmera e camadas
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("iso");
  const [showLabels, setShowLabels] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [showCinema, setShowCinema] = useState(true);
  const [showFloorTex, setShowFloorTex] = useState(true);
  const [nightMode, setNightMode] = useState(false);

  // Mobile / drawers / modals
  const [mobileSideOpen, setMobileSideOpen] = useState(false);
  const [mobileViewMenuOpen, setMobileViewMenuOpen] = useState(false);
  const [mobileLayerMenuOpen, setMobileLayerMenuOpen] = useState(false);
  const [routeSheetMin, setRouteSheetMin] = useState(false);
  const [routeQrExpanded, setRouteQrExpanded] = useState(isTotemMode);
  const [routeQrDataUrl, setRouteQrDataUrl] = useState<string>("");

  // Modal de origem (Informar local / Ler QR)
  const [originModalOpen, setOriginModalOpen] = useState(false);
  const [originModalTab, setOriginModalTab] = useState<"manual" | "qr">("manual");
  const [originModalFloorId, setOriginModalFloorId] = useState<string>(model.defaultFloorId);
  const [originModalChoice, setOriginModalChoice] = useState<string>("");
  const [qrScanMsg, setQrScanMsg] = useState<string>(
    "Aponte para o QR code de localização do empreendimento. Ou use a câmera do celular: o QR abre esta página já com a sua posição.",
  );
  const pendingRouteTargetRef = useRef<NormalizedStore3D | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const qrStreamRef = useRef<{ stream: MediaStream; active: boolean } | null>(null);

  // Modal de QR codes imprimíveis
  const [qrPrintModalOpen, setQrPrintModalOpen] = useState(false);
  const [printableQrItems, setPrintableQrItems] = useState<
    Array<{ id: string; name: string; floorName: string; dataUrl: string }>
  >([]);

  // Tooltip e Toast
  const [hoverTip, setHoverTip] = useState<{ name: string; x: number; y: number } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Modo Totem: Screensaver + Programação de Anúncios + Avaliação do Atendimento
  const [isIdleScreen, setIsIdleScreen] = useState(false);
  const [adSlideIdx, setAdSlideIdx] = useState(0);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackRating, setFeedbackRating] = useState<number>(0);
  const [feedbackTags, setFeedbackTags] = useState<string[]>([]);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);

  // Telemetria (session_id único por sessão do navegador/visitante)
  const sessionIdRef = useRef<string>("");
  const idleStartMsRef = useRef<number | null>(null);
  const activeSearchRef = useRef<string>("");

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const activeFloor: NormalizedFloor3D = useMemo(
    () => model.floors.find((f) => f.id === activeFloorId) ?? model.floors[0],
    [model.floors, activeFloorId],
  );

  // Helper de telemetria não-bloqueante
  const sendTelemetry = useCallback(
    (body: Record<string, unknown>) => {
      if (!sessionIdRef.current) {
        sessionIdRef.current =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      const deviceType = isTotemMode
        ? "totem"
        : typeof window !== "undefined" && window.innerWidth <= 900
          ? "mobile"
          : "web";

      fetch(`/api/public/wayfinding/${encodeURIComponent(payload.brand.slug)}/log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          totem_id: activeTotem?.id ?? initialTotemId ?? null,
          session_id: sessionIdRef.current,
          device_type: deviceType,
          ...body,
        }),
      }).catch(() => {});
    },
    [payload.brand.slug, isTotemMode, activeTotem?.id, initialTotemId],
  );

  // Registra acesso inicial + heartbeat periódico no modo totem
  useEffect(() => {
    sendTelemetry({
      event_type: "access",
      search_term: "__access__",
      results_count: model.stores.length,
      route_generated: false,
    });

    if (!isTotemMode) return;
    const hb = window.setInterval(() => {
      sendTelemetry({
        event_type: "heartbeat",
        search_term: "__heartbeat__",
        results_count: 1,
        route_generated: false,
      });
    }, 60_000);
    return () => window.clearInterval(hb);
  }, [sendTelemetry, isTotemMode, model.stores.length]);

  // Resolve origem inicial a partir de totem, query param ou localStorage
  const resolveOriginByKey = useCallback(
    (rawKey: string | null | undefined): NormalizedOrigin3D | null => {
      if (!rawKey) return null;
      const clean = rawKey.trim().toLowerCase();
      if (!clean) return null;

      // 1. Por ponto / totem / qr_slug
      const byOrigin = model.origins.find(
        (o) =>
          o.id.toLowerCase() === clean ||
          (o.qrSlug && o.qrSlug.toLowerCase() === clean) ||
          (o.nodeId && o.nodeId.toLowerCase() === clean) ||
          (o.totemId && o.totemId.toLowerCase() === clean),
      );
      if (byOrigin) return byOrigin;

      // 2. Por loja (slug ou id)
      const byStore = model.stores.find(
        (s) => s.slug.toLowerCase() === clean || s.id.toLowerCase() === clean,
      );
      if (byStore) {
        const fl = model.floors.find((f) => f.id === byStore.floorId) ?? model.floors[0];
        return {
          id: byStore.slug,
          label: byStore.name,
          floorId: byStore.floorId,
          floorName: byStore.floorName,
          levelOrder: byStore.levelOrder,
          pt: byStore.door ?? fl.points[0]?.pt ?? fl.defaultFocus,
          nodeId: byStore.nodeId,
          qrSlug: null,
          kind: "store",
        };
      }
      return null;
    },
    [model],
  );

  useEffect(() => {
    let resolved: NormalizedOrigin3D | null = null;
    if (activeTotem) {
      resolved =
        resolveOriginByKey(activeTotem.id) ??
        resolveOriginByKey(activeTotem.code) ??
        resolveOriginByKey(activeTotem.node_id);
    }
    if (!resolved && initialOriginSlug) {
      resolved = resolveOriginByKey(initialOriginSlug);
    }
    if (!resolved && !isTotemMode) {
      try {
        const saved = localStorage.getItem(`nm3d.origin.${payload.brand.slug}`);
        if (saved) resolved = resolveOriginByKey(saved);
      } catch {
        // ignore storage errors
      }
    }
    if (!resolved && isTotemMode && model.origins.length > 0) {
      resolved = model.origins[0];
    }
    if (resolved) setActiveOrigin(resolved);
  }, [activeTotem, initialOriginSlug, isTotemMode, model.origins, payload.brand.slug, resolveOriginByKey]);

  const persistOrigin = useCallback(
    (orig: NormalizedOrigin3D | null) => {
      setActiveOrigin(orig);
      if (!isTotemMode) {
        try {
          localStorage.setItem(`nm3d.origin.${payload.brand.slug}`, orig ? orig.id : "");
        } catch {
          // ignore
        }
      }
    },
    [isTotemMode, payload.brand.slug],
  );

  // ================== THREE.JS SCENE REFS ==================
  const cvRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animRef = useRef<CameraAnim | null>(null);

  const floorRootRef = useRef<THREE.Group | null>(null);
  const wallsGroupRef = useRef<THREE.Group | null>(null);
  const labelsGroupRef = useRef<THREE.Group | null>(null);
  const cinemaGroupRef = useRef<THREE.Group | null>(null);
  const routeGroupRef = useRef<THREE.Group | null>(null);
  const floorPlaneRef = useRef<THREE.Mesh | null>(null);
  const floorTexRef = useRef<THREE.Texture | null>(null);
  const pickablesRef = useRef<THREE.Object3D[]>([]);
  const storeMeshesRef = useRef<Map<string, THREE.Mesh[]>>(new Map());
  const markerConeRef = useRef<THREE.Mesh | null>(null);
  const markerRingRef = useRef<THREE.Mesh | null>(null);
  const originBallRef = useRef<THREE.Mesh | null>(null);
  const originLabelRef = useRef<THREE.Sprite | null>(null);
  const routeDotsRef = useRef<THREE.Mesh[]>([]);
  const routePoints3DRef = useRef<THREE.Vector3[]>([]);
  const routeCumDistRef = useRef<number[]>([]);
  const routeTotalLenRef = useRef<number>(0);
  const selectedStoreIdRef = useRef<string | null>(null);
  const activeRouteRef = useRef<Route3DResult | null>(null);

  // Helpers de coordenada 2D -> 3D do piso ativo
  const coordTo3D = useCallback((fl: NormalizedFloor3D, x: number, y: number, elev = 0) => {
    const [bx0, by0, bx1, by1] = fl.box;
    const cx = (bx0 + bx1) / 2;
    const cy = (by0 + by1) / 2;
    return new THREE.Vector3((x - cx) * fl.scale, elev, (y - cy) * fl.scale);
  }, []);

  const animateCamera = useCallback((pos: THREE.Vector3, tgt: THREE.Vector3, ms = 900) => {
    const cam = cameraRef.current;
    const ctl = controlsRef.current;
    if (!cam || !ctl) return;
    animRef.current = {
      t: performance.now(),
      ms,
      p0: cam.position.clone(),
      t0: ctl.target.clone(),
      pos: pos.clone(),
      tgt: tgt.clone(),
    };
  }, []);

  const applyCameraPreset = useCallback(
    (preset: CameraPreset, fl: NormalizedFloor3D = activeFloor) => {
      const focus = coordTo3D(fl, fl.defaultFocus[0], fl.defaultFocus[1], 0);
      setCameraPreset(preset);
      if (preset === "iso") {
        animateCamera(new THREE.Vector3(focus.x - 120, 125, focus.z + 165), focus);
      } else if (preset === "top") {
        animateCamera(new THREE.Vector3(focus.x, 320, focus.z + 0.01), focus);
      } else if (preset === "full") {
        animateCamera(new THREE.Vector3(0, 260, 230), new THREE.Vector3(0, 0, 0));
      } else if (preset === "walk") {
        const [bx0, by0, bx1, by1] = fl.box;
        const pStart = coordTo3D(fl, bx0 + (bx1 - bx0) * 0.36, (by0 + by1) / 2, 3.6);
        const pLook = coordTo3D(fl, bx0 + (bx1 - bx0) * 0.65, (by0 + by1) / 2, 2.6);
        animateCamera(pStart, pLook);
      }
    },
    [activeFloor, animateCamera, coordTo3D],
  );

  const fitCameraToRoute = useCallback((pts3D: THREE.Vector3[]) => {
    const cam = cameraRef.current;
    const cv = cvRef.current;
    if (!cam || !cv || pts3D.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of pts3D) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    const isMobile = window.innerWidth <= 900;
    const cw = Math.max(1, cv.clientWidth);
    const ch = Math.max(1, cv.clientHeight);
    const leftPad = !isMobile ? 395 : 0;
    const botPad = isMobile ? ch * 0.35 : 0;

    const spanX = Math.max(maxX - minX, 70) + 34;
    const spanZ = Math.max(maxZ - minZ, 48) + 34;
    const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
    const ratioW = Math.max(0.35, (cw - leftPad) / cw);
    const ratioH = Math.max(0.35, (ch - botPad - (isMobile ? 56 : 0)) / ch);
    const dist = Math.max(spanZ / (2 * tanHalf * ratioH), spanX / (2 * tanHalf * cam.aspect * ratioW)) * 1.06;

    const visH = 2 * dist * tanHalf;
    const visW = visH * cam.aspect;
    const cx = (minX + maxX) / 2 - (leftPad / cw) * (visW / 2);
    const cz = (minZ + maxZ) / 2 + ((botPad - (isMobile ? 56 : 0)) / ch) * (visH / 2);

    animateCamera(new THREE.Vector3(cx, dist, cz + 0.01), new THREE.Vector3(cx, 0, cz), 950);
    setCameraPreset("top");
  }, [animateCamera]);

  // Destaca a loja selecionada no 3D (cone + anel pulsante + emissive)
  const highlightStore3D = useCallback((store: NormalizedStore3D | null) => {
    const prevId = selectedStoreIdRef.current;
    if (prevId) {
      const prevMeshes = storeMeshesRef.current.get(prevId) ?? [];
      for (const m of prevMeshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive) mat.emissive.set("#000000");
      }
    }
    selectedStoreIdRef.current = store?.id ?? null;

    const cone = markerConeRef.current;
    const ring = markerRingRef.current;
    if (!store) {
      if (cone) cone.visible = false;
      if (ring) ring.visible = false;
      return;
    }

    const meshes = storeMeshesRef.current.get(store.id) ?? [];
    for (const m of meshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.emissive) {
        mat.emissive.set("#465fff");
        mat.emissiveIntensity = 0.55;
      }
    }

    const firstMesh = meshes[0];
    if (firstMesh && cone && ring) {
      const box = new THREE.Box3().setFromObject(firstMesh);
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      cone.position.set(cx, box.max.y + 4, cz);
      ring.position.set(cx, 0.2, cz);
      cone.visible = true;
      ring.visible = true;
    } else {
      if (cone) cone.visible = false;
      if (ring) ring.visible = false;
    }
  }, []);

  // Limpa malha de rota 3D
  const clearRoute3D = useCallback(() => {
    const rg = routeGroupRef.current;
    if (rg) {
      while (rg.children.length > 0) {
        const ch = rg.children[0];
        rg.remove(ch);
      }
    }
    routeDotsRef.current = [];
    routePoints3DRef.current = [];
    routeCumDistRef.current = [];
    routeTotalLenRef.current = 0;
    if (originBallRef.current) originBallRef.current.visible = false;
    if (originLabelRef.current) originLabelRef.current.visible = false;
  }, []);

  // Renderiza a trajetória 3D no piso ativo
  const drawRoute3D = useCallback(
    (route: Route3DResult, fl: NormalizedFloor3D) => {
      clearRoute3D();
      const rg = routeGroupRef.current;
      if (!rg) return;
      const pts2d = route.waypointsByFloor[fl.id] ?? route.activeWaypoints;
      if (pts2d.length < 2) return;

      const pts3 = pts2d.map((p) => coordTo3D(fl, p[0], p[1], 4.9));
      routePoints3DRef.current = pts3;

      const lineMat = new THREE.MeshBasicMaterial({
        color: "#465fff",
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });

      const cum = [0];
      let total = 0;
      for (let i = 1; i < pts3.length; i++) {
        const len = pts3[i].distanceTo(pts3[i - 1]);
        total += len;
        cum.push(total);
        if (len < 0.01) continue;

        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, len, 10), lineMat);
        cyl.position.copy(pts3[i]).add(pts3[i - 1]).multiplyScalar(0.5);
        cyl.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          pts3[i].clone().sub(pts3[i - 1]).normalize(),
        );
        cyl.renderOrder = 8;
        rg.add(cyl);

        const joint = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 10), lineMat);
        joint.position.copy(pts3[i]);
        joint.renderOrder = 8;
        rg.add(joint);
      }
      routeCumDistRef.current = cum;
      routeTotalLenRef.current = total;

      const dotMat = new THREE.MeshBasicMaterial({ color: "#ffffff", depthTest: false });
      const dotCount = Math.min(28, Math.max(4, Math.ceil(total / 5)));
      const dots: THREE.Mesh[] = [];
      for (let i = 0; i < dotCount; i++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 8), dotMat);
        dot.renderOrder = 9;
        rg.add(dot);
        dots.push(dot);
      }
      routeDotsRef.current = dots;

      if (originBallRef.current && originLabelRef.current) {
        originBallRef.current.position.copy(pts3[0]);
        originBallRef.current.visible = true;
        originLabelRef.current.position.set(pts3[0].x, pts3[0].y + 4.5, pts3[0].z);
        originLabelRef.current.visible = true;
      }

      window.setTimeout(() => fitCameraToRoute(pts3), 80);
    },
    [clearRoute3D, coordTo3D, fitCameraToRoute],
  );

  // Selecionar loja (abre drawer de detalhes e foca câmera)
  const selectStore = useCallback(
    (store: NormalizedStore3D, focusCam = true) => {
      setActiveRoute(null);
      activeRouteRef.current = null;
      clearRoute3D();
      setSelectedStore(store);
      setMobileSideOpen(false);

      if (store.has3D && store.floorId !== activeFloorId) {
        setActiveFloorId(store.floorId);
        // O efeito de rebuild do piso vai reaplicar o highlight e foco
        return;
      }

      highlightStore3D(store);
      if (focusCam) {
        const meshes = storeMeshesRef.current.get(store.id);
        const first = meshes?.[0];
        if (first) {
          const target = new THREE.Vector3(first.position.x, 0, first.position.z);
          animateCamera(new THREE.Vector3(target.x - 40, 55, target.z + 60), target, 800);
        }
      }
    },
    [activeFloorId, animateCamera, clearRoute3D, highlightStore3D],
  );

  // Iniciar rota até uma loja
  const startRouteTo = useCallback(
    (store: NormalizedStore3D, overrideOrigin?: NormalizedOrigin3D | null, accessibleOpt?: boolean) => {
      const originToUse = overrideOrigin ?? activeOrigin;
      if (!originToUse) {
        pendingRouteTargetRef.current = store;
        setOriginModalFloorId(activeFloorId);
        setOriginModalTab("manual");
        setOriginModalOpen(true);
        return;
      }

      if (!store.has3D) {
        showToast(`A planta do ${store.floorName} ainda não está disponível em 3D.`);
        return;
      }

      const useAccessible = accessibleOpt ?? requireAccessible;
      const result = compute3DRoute(payload, model, originToUse, store, {
        requireAccessible: useAccessible,
      });

      if (!result.found) {
        if (result.nonAccessibleFallbackExists) {
          showToast("Sem rota 100% acessível cadastrada; desative o filtro acessível para ver a rota padrão.");
        } else {
          showToast("Não foi possível traçar o trajeto até esta loja.");
        }
        return;
      }

      setSelectedStore(null);
      setActiveRoute(result);
      activeRouteRef.current = result;
      setRouteSheetMin(false);
      setMobileSideOpen(false);

      if (result.floorId !== activeFloorId) {
        setActiveFloorId(result.floorId);
      } else {
        highlightStore3D(store);
        drawRoute3D(result, activeFloor);
      }

      sendTelemetry({
        event_type: "route",
        search_term: activeSearchRef.current || store.name,
        matched_store_id: store.id,
        origin_node_id: originToUse.nodeId,
        results_count: 1,
        route_generated: true,
      });
    },
    [
      activeOrigin,
      activeFloorId,
      activeFloor,
      requireAccessible,
      payload,
      model,
      highlightStore3D,
      drawRoute3D,
      sendTelemetry,
      showToast,
    ],
  );

  const endRoute = useCallback(() => {
    clearRoute3D();
    setActiveRoute(null);
    activeRouteRef.current = null;
    highlightStore3D(null);
    applyCameraPreset("iso", activeFloor);
  }, [clearRoute3D, highlightStore3D, applyCameraPreset, activeFloor]);

  // Ref estável para callback de clique 3D
  const onPickStoreRef = useRef<(store: NormalizedStore3D) => void>(() => {});
  useEffect(() => {
    onPickStoreRef.current = (st: NormalizedStore3D) => {
      selectStore(st, !activeRouteRef.current);
    };
  }, [selectStore]);

  // ================== INITIALIZE THREE.JS ENGINE ==================
  useEffect(() => {
    const container = cvRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#dfe6f3");
    scene.fog = new THREE.Fog("#dfe6f3", 380, 760);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      1,
      2000,
    );
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 12;
    controls.maxDistance = 520;
    controlsRef.current = controls;

    // Iluminação fiel ao Mapa3D-Praiamar
    scene.add(new THREE.HemisphereLight("#ffffff", "#9aa7c2", 1));
    const dirLight = new THREE.DirectionalLight("#ffffff", 1.1);
    dirLight.position.set(-120, 220, 140);
    scene.add(dirLight);

    const floorRoot = new THREE.Group();
    scene.add(floorRoot);
    floorRootRef.current = floorRoot;

    const routeGroup = new THREE.Group();
    scene.add(routeGroup);
    routeGroupRef.current = routeGroup;

    // Indicador de seleção (cone azul invertido + anel pulsante)
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 3.2, 20),
      new THREE.MeshStandardMaterial({
        color: "#465fff",
        emissive: "#465fff",
        emissiveIntensity: 0.6,
      }),
    );
    cone.rotation.x = Math.PI;
    cone.visible = false;
    scene.add(cone);
    markerConeRef.current = cone;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.1, 32),
      new THREE.MeshBasicMaterial({
        color: "#465fff",
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);
    markerRingRef.current = ring;

    // Marcador "Você está aqui" (esfera verde pulsante + sprite)
    const originBall = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 20, 20),
      new THREE.MeshBasicMaterial({ color: "#12b76a", depthTest: false }),
    );
    originBall.renderOrder = 11;
    originBall.visible = false;
    scene.add(originBall);
    originBallRef.current = originBall;

    const originLabel = makeSpriteLabel("Você está aqui", "", 0.9);
    originLabel.visible = false;
    scene.add(originLabel);
    originLabelRef.current = originLabel;

    // Raycaster para clique & hover
    const raycaster = new THREE.Raycaster();
    let downPt: [number, number] = [0, 0];

    const pick = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      return raycaster.intersectObjects(pickablesRef.current, false)[0] ?? null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downPt = [ev.clientX, ev.clientY];
      animRef.current = null;
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downPt[0], ev.clientY - downPt[1]) > 6) return;
      const hit = pick(ev);
      const st = hit?.object?.userData as NormalizedStore3D | undefined;
      if (st?.id) {
        onPickStoreRef.current(st);
      }
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerType === "touch") return;
      const hit = pick(ev);
      const st = hit?.object?.userData as NormalizedStore3D | undefined;
      renderer.domElement.style.cursor = st ? "pointer" : "grab";
      if (st?.name) {
        setHoverTip({ name: st.name, x: ev.clientX + 14, y: ev.clientY + 14 });
      } else {
        setHoverTip(null);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointermove", onPointerMove);

    // ResizeObserver para manter canvas sempre responsivo
    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // Loop de animação
    const clock = new THREE.Clock();
    let rafId = 0;

    const sampleRoutePoint = (dist: number): THREE.Vector3 => {
      const cum = routeCumDistRef.current;
      const pts = routePoints3DRef.current;
      const total = routeTotalLenRef.current;
      if (!pts.length || total <= 0) return new THREE.Vector3();
      const d = ((dist % total) + total) % total;
      let idx = 1;
      while (idx < cum.length - 1 && cum[idx] < d) idx++;
      const span = cum[idx] - cum[idx - 1] || 1;
      const alpha = (d - cum[idx - 1]) / span;
      return pts[idx - 1].clone().lerp(pts[idx], alpha);
    };

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();

      // Interpolação suave da câmera (easeInOutQuad)
      const anim = animRef.current;
      if (anim) {
        const p = Math.min(1, (performance.now() - anim.t) / anim.ms);
        const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        camera.position.lerpVectors(anim.p0, anim.pos, ease);
        controls.target.lerpVectors(anim.t0, anim.tgt, ease);
        if (p >= 1) animRef.current = null;
      }

      // Anel pulsante de seleção
      if (cone.visible) {
        const pulse = (t * 1.2) % 1;
        ring.scale.setScalar(1 + pulse);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - pulse);
      }

      // Esferas brancas percorrendo a trajetória 3D + pulso verde na origem
      const dots = routeDotsRef.current;
      const total = routeTotalLenRef.current;
      if (dots.length && total > 0) {
        const spacing = total / dots.length;
        for (let i = 0; i < dots.length; i++) {
          dots[i].position.copy(sampleRoutePoint(t * 7 + i * spacing));
        }
      }
      if (originBall.visible) {
        originBall.scale.setScalar(1 + 0.15 * Math.sin(t * 5));
      }

      // Fade de nomes por distância (> 260)
      const lg = labelsGroupRef.current;
      if (lg) {
        for (const child of lg.children) {
          if (child instanceof THREE.Sprite) {
            const dist = camera.position.distanceTo(child.position);
            child.material.opacity = dist > 260 ? 0 : 1;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // ================== BUILD ACTIVE FLOOR 3D GEOMETRY ==================
  useEffect(() => {
    const floorRoot = floorRootRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!floorRoot || !camera || !controls) return;

    while (floorRoot.children.length > 0) {
      floorRoot.remove(floorRoot.children[0]);
    }
    pickablesRef.current = [];
    storeMeshesRef.current.clear();

    const fl = activeFloor;
    const [bx0, by0, bx1, by1] = fl.box;
    const cx = (bx0 + bx1) / 2;
    const cy = (by0 + by1) / 2;
    const tx = (x: number) => (x - cx) * fl.scale;
    const tz = (y: number) => (y - cy) * fl.scale;

    const planeW = Math.max(40, (bx1 - bx0) * fl.scale);
    const planeH = Math.max(40, (by1 - by0) * fl.scale);

    // Textura da planta baixa (imagem/SVG/PDF ou grid arquitetônico fallback)
    const fallbackTex = new THREE.CanvasTexture(
      makeFallbackFloorCanvas(bx1 - bx0, by1 - by0, fl.name),
    );
    fallbackTex.colorSpace = THREE.SRGBColorSpace;
    floorTexRef.current = fallbackTex;

    const floorMat = new THREE.MeshStandardMaterial({
      map: showFloorTex ? fallbackTex : null,
      roughness: 0.95,
      color: nightMode ? "#8a94ad" : "#ffffff",
    });

    if (fl.imageUrl) {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      loader.load(
        fl.imageUrl,
        (loadedTex) => {
          loadedTex.colorSpace = THREE.SRGBColorSpace;
          loadedTex.anisotropy = 8;
          floorTexRef.current = loadedTex;
          if (floorPlaneRef.current) {
            const m = floorPlaneRef.current.material as THREE.MeshStandardMaterial;
            m.map = showFloorTex ? loadedTex : null;
            m.needsUpdate = true;
          }
        },
        undefined,
        () => {
          // mantém fallback canvas
        },
      );
    }

    const floorPlane = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), floorMat);
    floorPlane.rotation.x = -Math.PI / 2;
    floorRoot.add(floorPlane);
    floorPlaneRef.current = floorPlane;

    // Laje 3D abaixo da planta
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(planeW, 1.2, planeH),
      new THREE.MeshStandardMaterial({ color: "#aab4c8" }),
    );
    slab.position.y = -0.62;
    floorRoot.add(slab);

    // Paredes e pilares (InstancedMesh para 60fps constantes)
    const wallsGroup = new THREE.Group();
    wallsGroup.visible = showWalls;
    floorRoot.add(wallsGroup);
    wallsGroupRef.current = wallsGroup;

    const wallH = 4.2;
    const wallT = 0.28;
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    if (fl.walls.length > 0) {
      const wallMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.8 }),
        fl.walls.length,
      );
      fl.walls.forEach((w, idx) => {
        const x1 = tx(w[0]);
        const z1 = tz(w[1]);
        const x2 = tx(w[2]);
        const z2 = tz(w[3]);
        const len = Math.hypot(x2 - x1, z2 - z1) + wallT;
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(z2 - z1, x2 - x1));
        pos.set((x1 + x2) / 2, wallH / 2, (z1 + z2) / 2);
        scl.set(len, wallH, wallT);
        mat4.compose(pos, quat, scl);
        wallMesh.setMatrixAt(idx, mat4);
      });
      wallsGroup.add(wallMesh);
    }

    if (fl.cols.length > 0) {
      const colMesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: "#64748b" }),
        fl.cols.length,
      );
      const idQ = new THREE.Quaternion();
      fl.cols.forEach((c, idx) => {
        const size = Math.max(0.6, c[2] * fl.scale);
        mat4.compose(pos.set(tx(c[0]), wallH / 2, tz(c[1])), idQ, scl.set(size, wallH, size));
        colMesh.setMatrixAt(idx, mat4);
      });
      wallsGroup.add(colMesh);
    }

    // Lojas e labels
    const labelsGroup = new THREE.Group();
    labelsGroup.visible = showLabels;
    floorRoot.add(labelsGroup);
    labelsGroupRef.current = labelsGroup;

    const storesGroup = new THREE.Group();
    floorRoot.add(storesGroup);

    const floorStores = model.stores.filter((s) => s.floorId === fl.id);
    const kioskNames = new Set(fl.kiosks.map((k) => normalizeSearchText(k.name)));

    for (const st of floorStores) {
      if (st.kind === "cinema" || kioskNames.has(normalizeSearchText(st.name))) continue;
      if (!st.rect || !st.height) continue;

      const [r0, r1, r2, r3] = st.rect;
      const bw = Math.max(1.2, (r2 - r0) * fl.scale - 0.35);
      const bd = Math.max(1.2, (r3 - r1) * fl.scale - 0.35);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(bw, st.height, bd),
        new THREE.MeshStandardMaterial({
          color: resolveCategoryColor(st.category, st.kind),
          transparent: true,
          opacity: st.height < 1 ? 0.45 : 0.9,
          roughness: 0.55,
        }),
      );
      mesh.position.set(tx((r0 + r2) / 2), st.height / 2 + 0.02, tz((r1 + r3) / 2));
      mesh.userData = st;

      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: "#0f172a", transparent: true, opacity: 0.35 }),
      );
      mesh.add(wire);
      storesGroup.add(mesh);
      pickablesRef.current.push(mesh);
      storeMeshesRef.current.set(st.id, [mesh]);

      const sub =
        st.kind === "vago"
          ? "espaço disponível"
          : st.unitCode && st.unitCode !== "—"
            ? `Loja ${st.unitCode}`
            : "";
      const lbl = makeSpriteLabel(st.name, sub, 1);
      lbl.position.set(mesh.position.x, st.height + 3.2, mesh.position.z);
      lbl.userData = st;
      labelsGroup.add(lbl);
    }

    // Cinema blocks
    const cinemaGroup = new THREE.Group();
    cinemaGroup.visible = showCinema;
    floorRoot.add(cinemaGroup);
    cinemaGroupRef.current = cinemaGroup;

    const cinemaStore = floorStores.find((s) => s.kind === "cinema") ?? null;
    const cinemaMeshes: THREE.Mesh[] = [];
    for (const room of fl.cinema) {
      const [r0, r1, r2, r3] = room.rect;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          Math.max(1.5, (r2 - r0) * fl.scale - 0.3),
          7.5,
          Math.max(1.5, (r3 - r1) * fl.scale - 0.3),
        ),
        new THREE.MeshStandardMaterial({
          color: "#7f1d1d",
          transparent: true,
          opacity: 0.82,
          roughness: 0.6,
        }),
      );
      mesh.position.set(tx((r0 + r2) / 2), 3.75, tz((r1 + r3) / 2));
      mesh.add(
        new THREE.LineSegments(
          new THREE.EdgesGeometry(mesh.geometry),
          new THREE.LineBasicMaterial({ color: "#fecaca", transparent: true, opacity: 0.5 }),
        ),
      );
      if (cinemaStore) {
        mesh.userData = cinemaStore;
        cinemaMeshes.push(mesh);
        pickablesRef.current.push(mesh);
      }
      cinemaGroup.add(mesh);

      const lbl = makeSpriteLabel(room.name.replace("Cinemark · ", ""), "Cinema", 0.8);
      lbl.position.set(mesh.position.x, 9.2, mesh.position.z);
      lbl.visible = showLabels;
      cinemaGroup.add(lbl);
    }
    if (cinemaStore && cinemaMeshes.length > 0) {
      storeMeshesRef.current.set(cinemaStore.id, cinemaMeshes);
    }

    // Quiosques
    for (const k of fl.kiosks) {
      const [r0, r1, r2, r3] = k.rect;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          Math.max(1, (r2 - r0) * fl.scale),
          2.4,
          Math.max(1, (r3 - r1) * fl.scale),
        ),
        new THREE.MeshStandardMaterial({ color: "#f59e0b" }),
      );
      mesh.position.set(tx((r0 + r2) / 2), 1.2, tz((r1 + r3) / 2));
      const st = floorStores.find(
        (s) => normalizeSearchText(s.name) === normalizeSearchText(k.name),
      );
      if (st) {
        mesh.userData = st;
        storeMeshesRef.current.set(st.id, [mesh]);
        pickablesRef.current.push(mesh);
      }
      storesGroup.add(mesh);

      const lbl = makeSpriteLabel(k.name, k.code ? `Quiosque ${k.code}` : "Quiosque", 0.8);
      lbl.position.set(mesh.position.x, 5, mesh.position.z);
      labelsGroup.add(lbl);
    }

    // Posiciona câmera inicial isométrica para o piso
    const focus = new THREE.Vector3(tx(fl.defaultFocus[0]), 0, tz(fl.defaultFocus[1]));
    camera.position.set(focus.x - 120, 125, focus.z + 165);
    controls.target.copy(focus);
    controls.update();

    // Se houver rota ativa ou loja selecionada neste piso, redesenha
    if (activeRouteRef.current && activeRouteRef.current.floorId === fl.id) {
      highlightStore3D(activeRouteRef.current.destination);
      drawRoute3D(activeRouteRef.current, fl);
    } else if (selectedStore && selectedStore.floorId === fl.id) {
      highlightStore3D(selectedStore);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFloor, model]);

  // ================== LAYER & NIGHT MODE TOGGLES ==================
  useEffect(() => {
    if (labelsGroupRef.current) labelsGroupRef.current.visible = showLabels;
    if (cinemaGroupRef.current) {
      cinemaGroupRef.current.children.forEach((ch) => {
        if (ch instanceof THREE.Sprite) ch.visible = showLabels;
      });
    }
  }, [showLabels]);

  useEffect(() => {
    if (wallsGroupRef.current) wallsGroupRef.current.visible = showWalls;
  }, [showWalls]);

  useEffect(() => {
    if (cinemaGroupRef.current) cinemaGroupRef.current.visible = showCinema;
  }, [showCinema]);

  useEffect(() => {
    if (!floorPlaneRef.current) return;
    const mat = floorPlaneRef.current.material as THREE.MeshStandardMaterial;
    mat.map = showFloorTex ? floorTexRef.current : null;
    mat.color.set(
      showFloorTex ? (nightMode ? "#8a94ad" : "#ffffff") : nightMode ? "#1e293b" : "#e8edf6",
    );
    mat.needsUpdate = true;
  }, [showFloorTex, nightMode]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const bgHex = nightMode ? "#0b1220" : "#dfe6f3";
    scene.background = new THREE.Color(bgHex);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.set(bgHex);
  }, [nightMode]);

  // ================== INITIAL DESTINATION AUTO-SELECT ==================
  const didAutoDestRef = useRef(false);
  useEffect(() => {
    if (didAutoDestRef.current || !initialDestination) return;
    const norm = normalizeSearchText(initialDestination);
    const match = model.stores.find(
      (s) =>
        s.slug === initialDestination ||
        s.id === initialDestination ||
        normalizeSearchText(s.name) === norm ||
        normalizeSearchText(s.name).includes(norm),
    );
    if (!match) return;
    didAutoDestRef.current = true;
    window.setTimeout(() => {
      if (activeOrigin) {
        startRouteTo(match, activeOrigin);
      } else {
        selectStore(match, true);
      }
    }, 450);
  }, [initialDestination, model.stores, activeOrigin, selectStore, startRouteTo]);

  // ================== SEARCH & FILTERING + TELEMETRY ==================
  const visibleStores = useMemo(() => {
    const tokens = normalizeSearchText(searchQuery).split(/\s+/).filter(Boolean);
    return model.stores.filter((st) => {
      if (st.kind === "serv") return false;
      if (tokens.length > 0 && !tokens.every((tok) => st.searchHaystack.includes(tok))) {
        return false;
      }
      if (activeChip) {
        if (groupMode === "f" && st.floorId !== activeChip) return false;
        if (groupMode === "c" && st.category !== activeChip) return false;
      }
      return true;
    });
  }, [model.stores, searchQuery, activeChip, groupMode]);

  // Telemetria debounced de pesquisas (retornou info vs não retornou info)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    activeSearchRef.current = trimmed;
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      const tokens = normalizeSearchText(trimmed).split(/\s+/).filter(Boolean);
      const matches = model.stores.filter(
        (s) => s.kind !== "serv" && tokens.every((tok) => s.searchHaystack.includes(tok)),
      );
      sendTelemetry({
        event_type: "search",
        search_term: trimmed,
        results_count: matches.length,
        matched_store_id: matches[0]?.id ?? null,
        route_generated: false,
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [searchQuery, model.stores, sendTelemetry]);

  const chipsList = useMemo(() => {
    if (groupMode === "f") {
      const sortedFloors = [...model.floors].sort((a, b) => b.levelOrder - a.levelOrder);
      return [
        { key: "", label: "Todos" },
        ...sortedFloors.map((f) => ({ key: f.id, label: f.name })),
      ];
    }
    const cats = Array.from(
      new Set(model.stores.filter((s) => s.kind !== "serv").map((s) => s.category)),
    ).sort((a, b) => a.localeCompare(b, "pt-BR"));
    return [{ key: "", label: "Todas" }, ...cats.map((c) => ({ key: c, label: c }))];
  }, [groupMode, model.floors, model.stores]);

  const groupedStores = useMemo(() => {
    const groups = new Map<string, { key: string; title: string; order: number; items: NormalizedStore3D[] }>();
    const floorOrderMap = new Map(model.floors.map((f) => [f.id, f.levelOrder]));
    const floorNameMap = new Map(model.floors.map((f) => [f.id, f.name]));

    for (const st of visibleStores) {
      const key = groupMode === "f" ? st.floorId : st.category || "Outros";
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          title: groupMode === "f" ? floorNameMap.get(key) ?? st.floorName : key,
          order: groupMode === "f" ? floorOrderMap.get(key) ?? 0 : 0,
          items: [],
        });
      }
      groups.get(key)!.items.push(st);
    }

    const list = Array.from(groups.values());
    list.forEach((g) => g.items.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));
    if (groupMode === "f") {
      list.sort((a, b) => b.order - a.order);
    } else {
      list.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
    }
    return list;
  }, [visibleStores, groupMode, model.floors]);

  // ================== D-PAD & KEYBOARD NAVIGATION ==================
  const stepNav = useCallback((action: "up" | "down" | "left" | "right" | "zi" | "zo" | "rl" | "rr") => {
    const cam = cameraRef.current;
    const ctl = controlsRef.current;
    if (!cam || !ctl) return;
    animRef.current = null;

    if (action === "rl" || action === "rr") {
      const offset = cam.position.clone().sub(ctl.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), action === "rl" ? 0.025 : -0.025);
      cam.position.copy(ctl.target).add(offset);
      return;
    }
    if (action === "zi" || action === "zo") {
      const offset = cam.position.clone().sub(ctl.target);
      const nextLen = Math.max(12, Math.min(520, offset.length() * (action === "zi" ? 0.985 : 1.015)));
      cam.position.copy(ctl.target).add(offset.setLength(nextLen));
      return;
    }

    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const speed = cam.position.distanceTo(ctl.target) * 0.014;
    const dx = action === "left" ? -1 : action === "right" ? 1 : 0;
    const dz = action === "up" ? 1 : action === "down" ? -1 : 0;
    const delta = fwd.multiplyScalar(dz * speed).add(right.multiplyScalar(dx * speed));
    cam.position.add(delta);
    ctl.target.add(delta);
  }, []);

  const dpadHoldRef = useRef<number | null>(null);
  const startDpadHold = (action: "up" | "down" | "left" | "right" | "zi" | "zo" | "rl" | "rr") => {
    if (dpadHoldRef.current) window.clearInterval(dpadHoldRef.current);
    stepNav(action);
    dpadHoldRef.current = window.setInterval(() => stepNav(action), 18);
  };
  const stopDpadHold = () => {
    if (dpadHoldRef.current) {
      window.clearInterval(dpadHoldRef.current);
      dpadHoldRef.current = null;
    }
  };

  useEffect(() => {
    const keyMap: Record<string, "up" | "down" | "left" | "right" | "zi" | "zo"> = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
      "+": "zi",
      "-": "zo",
    };
    const onKey = (ev: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const act = keyMap[ev.key];
      if (act) {
        ev.preventDefault();
        stepNav(act);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepNav]);

  // ================== ROUTE QR CODE GENERATION ==================
  useEffect(() => {
    if (!activeRoute || typeof window === "undefined") {
      setRouteQrDataUrl("");
      return;
    }
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}?origem=${encodeURIComponent(activeRoute.origin.id)}&destino=${encodeURIComponent(activeRoute.destination.slug)}`;
    QRCode.toDataURL(url, { width: 220, margin: 1 })
      .then(setRouteQrDataUrl)
      .catch(() => setRouteQrDataUrl(""));
  }, [activeRoute]);

  // ================== PRINTABLE QR CODES MODAL ==================
  const openPrintableQRs = useCallback(async () => {
    setQrPrintModalOpen(true);
    const base =
      typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";
    const entries: Array<{ id: string; name: string; floorName: string }> = [
      ...model.origins.map((o) => ({ id: o.id, name: o.label, floorName: o.floorName })),
      ...model.stores
        .filter((s) => s.has3D && s.kind === "loja")
        .slice(0, 36)
        .map((s) => ({ id: s.slug, name: s.name, floorName: s.floorName })),
    ];
    const built = await Promise.all(
      entries.map(async (entry) => ({
        ...entry,
        dataUrl: await QRCode.toDataURL(`${base}?origem=${encodeURIComponent(entry.id)}`, {
          width: 180,
          margin: 1,
        }).catch(() => ""),
      })),
    );
    setPrintableQrItems(built);
  }, [model.origins, model.stores]);

  // ================== QR CAMERA SCANNER ==================
  const stopQrCamera = useCallback(() => {
    if (qrStreamRef.current) {
      qrStreamRef.current.active = false;
      qrStreamRef.current.stream.getTracks().forEach((tr) => tr.stop());
      qrStreamRef.current = null;
    }
  }, []);

  const closeOriginModal = useCallback(() => {
    stopQrCamera();
    setOriginModalOpen(false);
    pendingRouteTargetRef.current = null;
  }, [stopQrCamera]);

  const startQrScanner = useCallback(async () => {
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
      };
    };
    if (!win.BarcodeDetector || !navigator.mediaDevices) {
      setQrScanMsg(
        "Este navegador não lê QR code dentro da página. Abra a câmera do celular e aponte para o QR: ele abrirá o mapa já com sua posição.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      const vid = videoRef.current;
      if (vid) {
        vid.srcObject = stream;
        await vid.play();
      }
      const detector = new win.BarcodeDetector({ formats: ["qr_code"] });
      qrStreamRef.current = { stream, active: true };
      const scanLoop = async () => {
        if (!qrStreamRef.current?.active || !videoRef.current) return;
        try {
          const hits = await detector.detect(videoRef.current);
          if (hits.length > 0) {
            let code: string | null = null;
            try {
              code = new URL(hits[0].rawValue).searchParams.get("origem");
            } catch {
              code = hits[0].rawValue;
            }
            const found = resolveOriginByKey(code);
            if (found) {
              stopQrCamera();
              persistOrigin(found);
              setOriginModalOpen(false);
              const pending = pendingRouteTargetRef.current;
              pendingRouteTargetRef.current = null;
              if (pending) startRouteTo(pending, found);
              return;
            }
          }
        } catch {
          // continue scanning
        }
        window.setTimeout(scanLoop, 260);
      };
      scanLoop();
    } catch {
      setQrScanMsg(
        "Não foi possível acessar a câmera. Permita o acesso ou use a câmera do celular para ler o QR.",
      );
    }
  }, [persistOrigin, resolveOriginByKey, startRouteTo, stopQrCamera]);

  // ================== TOTEM IDLE SCREENSAVER & SCHEDULED ADS ==================
  const activeSlides = useMemo(
    () => resolveActiveTotemSlides(activeTotem, payload.resolvedAds),
    [activeTotem, payload.resolvedAds],
  );

  useEffect(() => {
    if (!isTotemMode) return;
    const timeoutMs = Math.max(20, activeTotem?.idle_timeout_seconds ?? 90) * 1000;
    let timerId = 0;

    const resetIdleTimer = () => {
      if (idleStartMsRef.current !== null) {
        const idleSec = Math.max(1, Math.round((Date.now() - idleStartMsRef.current) / 1000));
        idleStartMsRef.current = null;
        setIsIdleScreen(false);
        sendTelemetry({
          event_type: "idle_end",
          search_term: "__idle_end__",
          idle_duration_seconds: idleSec,
          results_count: 1,
          route_generated: false,
        });
      }
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        // Reseta tela do totem para o próximo visitante e registra início de inatividade
        idleStartMsRef.current = Date.now();
        setIsIdleScreen(true);
        setSearchQuery("");
        setSelectedStore(null);
        setActiveRoute(null);
        activeRouteRef.current = null;
        clearRoute3D();
        highlightStore3D(null);
        setFeedbackModalOpen(false);
        sendTelemetry({
          event_type: "idle_start",
          search_term: "__idle_start__",
          results_count: 1,
          route_generated: false,
        });
      }, timeoutMs);
    };

    const events = ["pointerdown", "keydown", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, resetIdleTimer));
    resetIdleTimer();

    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [isTotemMode, activeTotem?.idle_timeout_seconds, clearRoute3D, highlightStore3D, sendTelemetry]);

  // Rotação automática dos slides no screensaver do totem
  useEffect(() => {
    if (!isIdleScreen || activeSlides.length <= 1) return;
    const sec = Math.max(4, activeTotem?.ad_rotation_seconds ?? 10);
    const id = window.setInterval(() => {
      setAdSlideIdx((prev) => (prev + 1) % activeSlides.length);
    }, sec * 1000);
    return () => window.clearInterval(id);
  }, [isIdleScreen, activeSlides.length, activeTotem?.ad_rotation_seconds]);

  // ================== VISITOR SATISFACTION FEEDBACK ==================
  const submitFeedback = async () => {
    if (feedbackRating < 1 || feedbackRating > 5) {
      showToast("Selecione uma nota de 1 a 5 estrelas.");
      return;
    }
    setFeedbackSubmitting(true);
    try {
      const res = await fetch(
        `/api/public/wayfinding/${encodeURIComponent(payload.brand.slug)}/feedback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            totem_id: activeTotem?.id ?? initialTotemId ?? null,
            rating: feedbackRating,
            tags: feedbackTags,
            comment: feedbackComment.trim() || null,
            search_term: activeSearchRef.current || null,
            route_generated: Boolean(activeRoute),
            device_type: isTotemMode ? "totem" : "web",
          }),
        },
      );
      if (res.ok) {
        setFeedbackSent(true);
        showToast("Obrigado pela sua avaliação!");
        window.setTimeout(() => {
          setFeedbackModalOpen(false);
          setFeedbackSent(false);
          setFeedbackRating(0);
          setFeedbackTags([]);
          setFeedbackComment("");
        }, 1400);
      } else {
        showToast("Não foi possível registrar agora. Tente novamente.");
      }
    } catch {
      showToast("Erro de conexão ao enviar avaliação.");
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  // Opções para o modal de seleção manual de origem
  const originModalPoints = useMemo(() => {
    return model.origins.filter((o) => o.floorId === originModalFloorId);
  }, [model.origins, originModalFloorId]);

  const originModalStores = useMemo(() => {
    return model.stores
      .filter((s) => s.floorId === originModalFloorId && s.kind !== "serv" && s.kind !== "vago")
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [model.stores, originModalFloorId]);

  useEffect(() => {
    if (!originModalOpen) return;
    const firstVal = originModalPoints[0]?.id ?? originModalStores[0]?.slug ?? "";
    setOriginModalChoice(firstVal);
  }, [originModalOpen, originModalFloorId, originModalPoints, originModalStores]);

  const floorsWith3D = useMemo(
    () => model.floors.filter((f) => f.has3DPlan).sort((a, b) => a.levelOrder - b.levelOrder),
    [model.floors],
  );

  const rootClasses = [
    "m3d-root",
    nightMode ? "dk" : "",
    isTotemMode ? "totem" : "",
    mobileSideOpen ? "side" : "",
    activeRoute ? "routing" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const cleanDomain = (url: string | null) => {
    if (!url) return "";
    return url.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  };

  const activeSlide = activeSlides[adSlideIdx % Math.max(1, activeSlides.length)] ?? null;

  return (
    <div className={rootClasses}>
      {/* ================== SIDEBAR ================== */}
      <aside className="m3d-aside">
        <div className="m3d-br">
          <div className="m3d-lgo" style={{ background: payload.brand.primaryColor || "#465fff" }}>
            {payload.brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={payload.brand.logoUrl} alt={payload.brand.name} />
            ) : (
              payload.brand.name.charAt(0).toUpperCase()
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {payload.brand.name}
            </b>
            <small>
              {activeTotem ? `Totem: ${activeTotem.name}` : "Encontre lojas e chegue até elas"}
            </small>
          </div>
        </div>

        <input
          className="m3d-q"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar loja, produto ou categoria..."
          autoComplete="off"
        />

        <div className="m3d-seg">
          <button
            type="button"
            className={groupMode === "f" ? "on" : ""}
            onClick={() => {
              setGroupMode("f");
              setActiveChip("");
            }}
          >
            Por andar
          </button>
          <button
            type="button"
            className={groupMode === "c" ? "on" : ""}
            onClick={() => {
              setGroupMode("c");
              setActiveChip("");
            }}
          >
            Por categoria
          </button>
        </div>

        <div className="m3d-chips">
          {chipsList.map((ch) => (
            <button
              key={ch.key || "__all"}
              type="button"
              className={activeChip === ch.key ? "on" : ""}
              onClick={() => setActiveChip(ch.key)}
            >
              {ch.label}
            </button>
          ))}
        </div>

        <div className="m3d-cnt">{visibleStores.length} lojas</div>

        <ul className="m3d-lst">
          {groupedStores.length === 0 ? (
            <li className="emp">Nenhuma loja encontrada.</li>
          ) : (
            groupedStores.map((grp) => {
              const isCollapsed = collapsedGroups.has(grp.key);
              return (
                <React.Fragment key={grp.key}>
                  <li
                    className={`gh ${isCollapsed ? "c" : ""}`}
                    onClick={() => {
                      setCollapsedGroups((prev) => {
                        const next = new Set(prev);
                        if (next.has(grp.key)) next.delete(grp.key);
                        else next.add(grp.key);
                        return next;
                      });
                    }}
                  >
                    <span>{grp.title}</span>
                    <em>{grp.items.length}</em>
                  </li>
                  {!isCollapsed &&
                    grp.items.map((st) => (
                      <li
                        key={st.id}
                        className={selectedStore?.id === st.id || activeRoute?.destination.id === st.id ? "on" : ""}
                        onClick={() => selectStore(st, true)}
                      >
                        <i style={{ background: resolveCategoryColor(st.category, st.kind) }} />
                        <span>
                          {st.name}
                          {st.has3D ? <u>3D</u> : null}
                        </span>
                        <em>
                          {st.unitCode && st.unitCode !== "—" ? st.unitCode : ""}
                          {groupMode === "c" ? ` · ${st.floorName}` : ""}
                        </em>
                      </li>
                    ))}
                </React.Fragment>
              );
            })
          )}
        </ul>

        {!isTotemMode ? (
          <div className="m3d-ft">
            <span>Mapa 3D · {activeFloor.name}</span>
            <button type="button" onClick={openPrintableQRs}>
              QR de localização
            </button>
          </div>
        ) : (
          <div className="m3d-ft">
            <span>{activeTotem?.code ?? "Modo Totem"}</span>
            <button
              type="button"
              onClick={() => setFeedbackModalOpen(true)}
              style={{ fontWeight: 600, color: "#3641f5", borderColor: "#c7d7fe" }}
            >
              ⭐ Avaliar atendimento
            </button>
          </div>
        )}
      </aside>

      <div className="m3d-scrim" onClick={() => setMobileSideOpen(false)} />

      {/* ================== MAIN 3D STAGE ================== */}
      <main className="m3d-main">
        <div ref={cvRef} className="m3d-cv" />

        {/* Barra superior flutuante */}
        <div className="m3d-bar">
          <button
            type="button"
            className="m3d-ib"
            onClick={() => setMobileSideOpen((v) => !v)}
          >
            ☰ Lojas
          </button>
          <button
            type="button"
            className="m3d-ib"
            title="Vista"
            onClick={() => {
              setMobileViewMenuOpen((v) => !v);
              setMobileLayerMenuOpen(false);
            }}
          >
            🎥
          </button>
          {!isTotemMode && (
            <button
              type="button"
              className="m3d-ib"
              title="Camadas"
              onClick={() => {
                setMobileLayerMenuOpen((v) => !v);
                setMobileViewMenuOpen(false);
              }}
            >
              ◫
            </button>
          )}

          {/* Seletor de pisos 3D quando houver mais de 1 piso mapeado */}
          {floorsWith3D.length > 1 && (
            <div className="m3d-card">
              {floorsWith3D.map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  className={fl.id === activeFloor.id ? "on" : ""}
                  onClick={() => setActiveFloorId(fl.id)}
                >
                  {fl.name}
                </button>
              ))}
            </div>
          )}

          {/* Presets de câmera */}
          <div className={`m3d-card collapsible ${mobileViewMenuOpen ? "open" : ""}`}>
            {(
              [
                ["iso", "Isométrica"],
                ["top", "Topo"],
                ["full", "Prédio todo"],
                ["walk", "Corredor"],
              ] as Array<[CameraPreset, string]>
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                className={cameraPreset === preset ? "on" : ""}
                onClick={() => {
                  applyCameraPreset(preset);
                  setMobileViewMenuOpen(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Camadas */}
          {!isTotemMode && (
            <div className={`m3d-card collapsible ${mobileLayerMenuOpen ? "open" : ""}`}>
              <label>
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(e) => setShowLabels(e.target.checked)}
                />
                Nomes
              </label>
              {activeFloor.walls.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={showWalls}
                    onChange={(e) => setShowWalls(e.target.checked)}
                  />
                  Paredes
                </label>
              )}
              {activeFloor.cinema.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={showCinema}
                    onChange={(e) => setShowCinema(e.target.checked)}
                  />
                  Cinema
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={showFloorTex}
                  onChange={(e) => setShowFloorTex(e.target.checked)}
                />
                Planta
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={nightMode}
                  onChange={(e) => setNightMode(e.target.checked)}
                />
                Noite
              </label>
            </div>
          )}

          {/* Botão de origem ("Onde estou") */}
          <button
            type="button"
            className="m3d-org"
            onClick={() => {
              if (isTotemMode) return;
              setOriginModalFloorId(activeOrigin?.floorId ?? activeFloor.id);
              setOriginModalTab("manual");
              setOriginModalOpen(true);
            }}
          >
            {activeOrigin ? (
              <>
                <span>📍 {activeOrigin.label}</span>
                <em>{activeOrigin.floorName}</em>
                {!isTotemMode && <i>✎</i>}
              </>
            ) : (
              <b>📍 Definir onde estou</b>
            )}
          </button>
        </div>

        {/* Legenda de categorias */}
        <div className="m3d-leg">
          {[
            ["Moda", "#6366f1"],
            ["Esportes", "#10b981"],
            ["Eletrônicos", "#3b82f6"],
            ["Casa", "#f59e0b"],
            ["Beleza", "#ec4899"],
            ["Alimentação", "#ef4444"],
            ["Lazer", "#8b5cf6"],
            ["Vago", "#cbd5e1"],
          ].map(([lbl, hex]) => (
            <span key={lbl}>
              <i style={{ background: hex }} />
              {lbl}
            </span>
          ))}
        </div>

        {/* D-Pad de controle 3D */}
        <div className="m3d-dpad">
          <button
            type="button"
            className="sp"
            title="Girar esquerda"
            onPointerDown={() => startDpadHold("rl")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ⟲
          </button>
          <button
            type="button"
            onPointerDown={() => startDpadHold("up")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ▲
          </button>
          <button
            type="button"
            className="sp"
            title="Girar direita"
            onPointerDown={() => startDpadHold("rr")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ⟳
          </button>
          <button
            type="button"
            onPointerDown={() => startDpadHold("left")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ◀
          </button>
          <button
            type="button"
            className="sp"
            title="Aproximar"
            onPointerDown={() => startDpadHold("zi")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ＋
          </button>
          <button
            type="button"
            onPointerDown={() => startDpadHold("right")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ▶
          </button>
          <span />
          <button
            type="button"
            onPointerDown={() => startDpadHold("down")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            ▼
          </button>
          <button
            type="button"
            className="sp"
            title="Afastar"
            onPointerDown={() => startDpadHold("zo")}
            onPointerUp={stopDpadHold}
            onPointerLeave={stopDpadHold}
            onPointerCancel={stopDpadHold}
          >
            －
          </button>
        </div>

        {/* Painel de detalhes da loja (#pn) */}
        <div className={`m3d-pn ${selectedStore ? "open" : ""}`}>
          {selectedStore && (
            <>
              <div className="m3d-grab" />
              <button
                type="button"
                className="x"
                onClick={() => {
                  setSelectedStore(null);
                  highlightStore3D(null);
                }}
              >
                ×
              </button>
              {selectedStore.bannerUrl && (
                <div
                  className="m3d-bn"
                  style={{ backgroundImage: `url('${selectedStore.bannerUrl}')` }}
                />
              )}
              <div className="m3d-hd">
                {(selectedStore.logoUrl || cleanDomain(selectedStore.website)) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className="m3d-lg"
                    src={
                      selectedStore.logoUrl ||
                      `https://www.google.com/s2/favicons?domain=${cleanDomain(selectedStore.website)}&sz=128`
                    }
                    alt={selectedStore.name}
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                )}
                <div>
                  <h3>{selectedStore.name}</h3>
                  <span className="m3d-tg">
                    {selectedStore.kind === "vago" ? "Espaço disponível" : selectedStore.category}
                  </span>
                </div>
              </div>
              <div className="m3d-cta">
                {selectedStore.has3D ? (
                  <button
                    type="button"
                    className="m3d-go"
                    onClick={() => startRouteTo(selectedStore)}
                  >
                    📍 Me leve até a loja
                  </button>
                ) : (
                  <button type="button" className="m3d-go off" disabled>
                    Rota indisponível · planta do {selectedStore.floorName} pendente
                  </button>
                )}
              </div>
              <div className="m3d-rw">
                <span>Localização</span>
                <b>
                  {selectedStore.floorName}
                  {selectedStore.unitCode && selectedStore.unitCode !== "—"
                    ? ` · Loja ${selectedStore.unitCode}`
                    : ""}
                </b>
              </div>
              {selectedStore.areaSqm ? (
                <div className="m3d-rw">
                  <span>Área</span>
                  <b>{selectedStore.areaSqm.toLocaleString("pt-BR")} m²</b>
                </div>
              ) : null}
              <div className="m3d-rw">
                <span>Categoria</span>
                <b>{selectedStore.category}</b>
              </div>
              {selectedStore.openingHours && (
                <div className="m3d-rw">
                  <span>Horário</span>
                  <b>{selectedStore.openingHours}</b>
                </div>
              )}
              {selectedStore.phone && (
                <div className="m3d-rw">
                  <span>Telefone</span>
                  <b>
                    <a href={`tel:${selectedStore.phone.replace(/[^\d+]/g, "")}`}>
                      {selectedStore.phone}
                    </a>
                  </b>
                </div>
              )}
              {selectedStore.whatsapp && (
                <div className="m3d-rw">
                  <span>WhatsApp</span>
                  <b>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={`https://wa.me/${selectedStore.whatsapp.replace(/\D/g, "")}`}
                    >
                      +{selectedStore.whatsapp.replace(/\D/g, "")}
                    </a>
                  </b>
                </div>
              )}
              {selectedStore.website && (
                <div className="m3d-rw">
                  <span>Site</span>
                  <b>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={
                        /^https?:\/\//i.test(selectedStore.website)
                          ? selectedStore.website
                          : `https://${selectedStore.website}`
                      }
                    >
                      {cleanDomain(selectedStore.website)}
                    </a>
                  </b>
                </div>
              )}
            </>
          )}
        </div>

        {/* Painel de trajetória ativa (#rc) */}
        <div className={`m3d-rc ${activeRoute ? "open" : ""} ${routeSheetMin ? "min" : ""}`}>
          {activeRoute && (
            <>
              <div
                className="m3d-rh"
                onClick={() => {
                  if (window.innerWidth <= 900) setRouteSheetMin((v) => !v);
                }}
              >
                <div className="m3d-grab" />
                <div className="m3d-rt">
                  <span className="m3d-dot" />
                  <div>
                    <b>{activeRoute.destination.name}</b>
                    <small>
                      {activeRoute.distanceMeters < 1
                        ? "a poucos metros"
                        : `${Math.round(activeRoute.distanceMeters)} m`}{" "}
                      · ~{activeRoute.walkMinutes} min a pé · {activeRoute.floorName}
                    </small>
                  </div>
                </div>
                <button
                  type="button"
                  className="m3d-x2"
                  title="Encerrar"
                  onClick={(e) => {
                    e.stopPropagation();
                    endRoute();
                  }}
                >
                  ×
                </button>
              </div>
              <div className="m3d-rb">
                <div className="m3d-from">
                  <span>
                    De: <b>{activeRoute.origin.label}</b>
                  </span>
                  <small>{activeRoute.origin.floorName}</small>
                  <label
                    style={{
                      marginLeft: "auto",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={requireAccessible}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setRequireAccessible(next);
                        startRouteTo(activeRoute.destination, activeRoute.origin, next);
                      }}
                    />
                    ♿ Acessível
                  </label>
                </div>

                <ol className="m3d-stp">
                  {activeRoute.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>

                {routeQrExpanded && routeQrDataUrl && (
                  <div className="m3d-qr">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={routeQrDataUrl} alt="QR Code da rota" />
                    <p>
                      <b>Leve o trajeto no celular</b>
                      <br />
                      Aponte a câmera para o QR code e o mapa abre já com o caminho.
                    </p>
                  </div>
                )}

                <div className="m3d-ra">
                  {!isTotemMode && (
                    <button type="button" onClick={() => setRouteQrExpanded((v) => !v)}>
                      {routeQrExpanded ? "Ocultar QR" : "Enviar para o celular"}
                    </button>
                  )}
                  {!isTotemMode && (
                    <button
                      type="button"
                      onClick={() => {
                        pendingRouteTargetRef.current = activeRoute.destination;
                        setOriginModalFloorId(activeOrigin?.floorId ?? activeFloor.id);
                        setOriginModalOpen(true);
                      }}
                    >
                      Trocar origem
                    </button>
                  )}
                  <button
                    type="button"
                    className="pri"
                    onClick={() => fitCameraToRoute(routePoints3DRef.current)}
                  >
                    Reenquadrar
                  </button>
                </div>

                {/* Avaliação rápida do atendimento do totem */}
                <div
                  style={{
                    marginTop: 12,
                    paddingTop: 10,
                    borderTop: "1px solid #f2f4f7",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 12, color: "#667085" }}>
                    Como foi o atendimento no mapa?
                  </span>
                  <button
                    type="button"
                    onClick={() => setFeedbackModalOpen(true)}
                    style={{
                      border: "1px solid #c7d7fe",
                      background: "#eef4ff",
                      color: "#3538cd",
                      borderRadius: 99,
                      padding: "4px 10px",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    ⭐ Avaliar
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Hover Tooltip */}
      {hoverTip && (
        <div className="m3d-tip" style={{ left: hoverTip.x, top: hoverTip.y }}>
          {hoverTip.name}
        </div>
      )}

      {/* Toast */}
      {toastMsg && <div className="m3d-toast">{toastMsg}</div>}

      {/* ================== MODAL DE ORIGEM ("ONDE VOCÊ ESTÁ?") ================== */}
      {originModalOpen && (
        <div
          className="m3d-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeOriginModal();
          }}
        >
          <div className="m3d-box">
            <button type="button" className="m3d-x3" onClick={closeOriginModal}>
              ×
            </button>
            <h3>Onde você está?</h3>
            <p className="m3d-sub">Informe seu local para eu calcular o caminho até a loja.</p>

            <div className="m3d-tabs">
              <button
                type="button"
                className={originModalTab === "manual" ? "on" : ""}
                onClick={() => {
                  stopQrCamera();
                  setOriginModalTab("manual");
                }}
              >
                Informar local
              </button>
              <button
                type="button"
                className={originModalTab === "qr" ? "on" : ""}
                onClick={() => setOriginModalTab("qr")}
              >
                Ler QR code
              </button>
            </div>

            {originModalTab === "manual" ? (
              <div>
                <label>
                  Em qual piso?
                  <select
                    value={originModalFloorId}
                    onChange={(e) => setOriginModalFloorId(e.target.value)}
                  >
                    {[...model.floors]
                      .sort((a, b) => b.levelOrder - a.levelOrder)
                      .map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {fl.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label>
                  Loja ou ponto de referência próximo
                  <select
                    value={originModalChoice}
                    onChange={(e) => setOriginModalChoice(e.target.value)}
                  >
                    {originModalPoints.length > 0 && (
                      <optgroup label="Pontos de referência / Totens">
                        {originModalPoints.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Lojas">
                      {originModalStores.map((st) => (
                        <option key={st.id} value={st.slug}>
                          {st.name}
                          {st.unitCode && st.unitCode !== "—" ? ` (${st.unitCode})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>

                <button
                  type="button"
                  className="m3d-pri m3d-wide"
                  onClick={() => {
                    const resolved = resolveOriginByKey(originModalChoice);
                    if (!resolved) {
                      showToast("Selecione um ponto válido.");
                      return;
                    }
                    persistOrigin(resolved);
                    const pending = pendingRouteTargetRef.current;
                    pendingRouteTargetRef.current = null;
                    setOriginModalOpen(false);
                    if (pending) {
                      startRouteTo(pending, resolved);
                    } else if (activeRoute) {
                      startRouteTo(activeRoute.destination, resolved);
                    }
                  }}
                >
                  Confirmar e traçar caminho
                </button>
              </div>
            ) : (
              <div>
                <div style={{ marginBottom: 10 }}>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    style={{
                      width: "100%",
                      borderRadius: 12,
                      background: "#0f172a",
                      maxHeight: 240,
                      objectFit: "cover",
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="m3d-pri m3d-wide"
                  onClick={startQrScanner}
                >
                  Abrir câmera e ler QR
                </button>
                <p className="m3d-sub" style={{ marginTop: 10 }}>
                  {qrScanMsg}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================== MODAL DE QR CODES IMPRIMÍVEIS ================== */}
      {qrPrintModalOpen && (
        <div
          className="m3d-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrPrintModalOpen(false);
          }}
        >
          <div className="m3d-box wide">
            <button
              type="button"
              className="m3d-x3"
              onClick={() => setQrPrintModalOpen(false)}
            >
              ×
            </button>
            <h3>QR codes de localização</h3>
            <p className="m3d-sub">
              Imprima e cole em cada ponto do empreendimento. Ao ler, o visitante abre o mapa 3D já
              sabendo exatamente onde está.
            </p>
            <div className="m3d-qg">
              {printableQrItems.map((item) => (
                <div key={item.id} className="m3d-qi">
                  {item.dataUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.dataUrl} alt={item.name} />
                  )}
                  <b>{item.name}</b>
                  <small>Você está aqui · {item.floorName}</small>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="m3d-pri m3d-wide"
              onClick={() => window.print()}
            >
              Imprimir
            </button>
          </div>
        </div>
      )}

      {/* ================== MODAL DE AVALIAÇÃO DO ATENDIMENTO ================== */}
      {feedbackModalOpen && (
        <div
          className="m3d-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFeedbackModalOpen(false);
          }}
        >
          <div className="m3d-box">
            <button
              type="button"
              className="m3d-x3"
              onClick={() => setFeedbackModalOpen(false)}
            >
              ×
            </button>
            {feedbackSent ? (
              <div style={{ textAlign: "center", padding: "24px 8px" }}>
                <div style={{ fontSize: 44, marginBottom: 8 }}>🎉</div>
                <h3>Avaliação enviada!</h3>
                <p className="m3d-sub">
                  Muito obrigado! Sua opinião nos ajuda a melhorar o atendimento.
                </p>
              </div>
            ) : (
              <>
                <h3>Avalie o atendimento</h3>
                <p className="m3d-sub">
                  Como foi sua experiência ao procurar lojas e rotas{" "}
                  {activeTotem ? `no ${activeTotem.name}` : "no mapa virtual"}?
                </p>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "center",
                    gap: 10,
                    margin: "12px 0 18px",
                  }}
                >
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setFeedbackRating(star)}
                      style={{
                        border: "1px solid #e4e7ec",
                        background: star <= feedbackRating ? "#fef0c7" : "#f9fafb",
                        borderColor: star <= feedbackRating ? "#f59e0b" : "#e4e7ec",
                        borderRadius: 14,
                        width: 54,
                        height: 54,
                        fontSize: 26,
                        cursor: "pointer",
                      }}
                    >
                      {star <= feedbackRating ? "★" : "☆"}
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
                  {FEEDBACK_TAGS.map((tag) => {
                    const on = feedbackTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setFeedbackTags((prev) =>
                            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                          )
                        }
                        style={{
                          border: `1px solid ${on ? "#465fff" : "#d0d5dd"}`,
                          background: on ? "#eef4ff" : "#fff",
                          color: on ? "#3538cd" : "#475467",
                          borderRadius: 99,
                          padding: "6px 12px",
                          fontSize: 12.5,
                          fontWeight: 500,
                          cursor: "pointer",
                        }}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  placeholder="Quer deixar alguma sugestão ou loja que não encontrou? (opcional)"
                  rows={3}
                  style={{
                    width: "100%",
                    border: "1px solid #d0d5dd",
                    borderRadius: 10,
                    padding: 10,
                    fontSize: 13.5,
                    resize: "none",
                  }}
                />

                <button
                  type="button"
                  disabled={feedbackSubmitting || feedbackRating === 0}
                  onClick={submitFeedback}
                  className="m3d-pri m3d-wide"
                  style={{ opacity: feedbackRating === 0 ? 0.5 : 1 }}
                >
                  {feedbackSubmitting ? "Enviando..." : "Enviar avaliação"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================== TOTEM IDLE SCREENSAVER (ANÚNCIOS PROGRAMADOS) ================== */}
      {isTotemMode && isIdleScreen && (
        <div
          onClick={() => {
            if (idleStartMsRef.current !== null) {
              const idleSec = Math.max(1, Math.round((Date.now() - idleStartMsRef.current) / 1000));
              idleStartMsRef.current = null;
              sendTelemetry({
                event_type: "idle_end",
                search_term: "__idle_end__",
                idle_duration_seconds: idleSec,
                results_count: 1,
                route_generated: false,
              });
            }
            setIsIdleScreen(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "#0b1220",
            color: "#fff",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            overflow: "hidden",
          }}
        >
          {activeSlide?.media_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeSlide.media_url}
              alt={activeSlide.title}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: 0.85,
              }}
            />
          ) : activeTotem?.idle_media_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeTotem.idle_media_url}
              alt={payload.brand.name}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: 0.75,
              }}
            />
          ) : null}

          <div
            style={{
              position: "relative",
              zIndex: 2,
              textAlign: "center",
              background: "rgba(15, 23, 42, 0.76)",
              backdropFilter: "blur(12px)",
              padding: "32px 44px",
              borderRadius: 28,
              border: "1px solid rgba(255,255,255,0.16)",
              maxWidth: "84vw",
            }}
          >
            {activeSlide && (
              <div
                style={{
                  fontSize: 13,
                  textTransform: "uppercase",
                  letterSpacing: "0.14em",
                  color: "#93c5fd",
                  marginBottom: 8,
                  fontWeight: 700,
                }}
              >
                {activeSlide.advertiser_name} · {activeSlide.title}
              </div>
            )}
            <h2 style={{ fontSize: 34, fontWeight: 700, margin: "0 0 10px" }}>
              {activeTotem?.idle_headline || `Bem-vindo ao ${payload.brand.name}`}
            </h2>
            <p style={{ fontSize: 18, color: "#cbd5e1", margin: "0 0 22px" }}>
              Toque em qualquer lugar da tela para abrir o Mapa 3D Interativo
            </p>
            <div
              style={{
                display: "inline-block",
                background: "#465fff",
                color: "#fff",
                padding: "14px 32px",
                borderRadius: 99,
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              🗺️ Toque para iniciar
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
