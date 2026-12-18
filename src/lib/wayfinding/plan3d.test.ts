import { describe, expect, it } from "vitest";
import {
  buildNormalized3DModel,
  compute3DRoute,
  resolveActiveTotemSlides,
} from "./plan3d";
import type { FloorPlan3DData, PublicWayfindingPayload, WayfindingTotem } from "./types";
import praiamarPlanJson from "./praiamar-2p-plan.json";

describe("plan3d — 3D model, Dijkstra routing & totem ad schedule", () => {
  it("constrói modelo 3D normalizado e calcula rota com instruções passo a passo a partir de plan_data", () => {
    const planData = praiamarPlanJson as unknown as FloorPlan3DData;
    const payload: PublicWayfindingPayload = {
      brand: {
        enterpriseId: "ent-1",
        slug: "praiamarshopping",
        name: "Praiamar Shopping",
        primaryColor: "#0a4169",
        accentColor: "#d99b26",
        logoUrl: null,
        whatsapp: null,
        openingHours: null,
        address: null,
      },
      floors: [
        {
          id: "floor-2p",
          enterprise_id: "ent-1",
          name: "2º Piso",
          level_order: 2,
          svg_url: "/wayfinding-samples/praiamar-2p-floor.jpg",
          width_px: 2048,
          height_px: 1448,
          meters_per_px: 0.08,
          is_active: true,
          plan_data: planData,
        },
      ],
      nodes: [],
      edges: [],
      stores: [],
      totems: [],
      resolvedAds: [],
    };

    const model = buildNormalized3DModel(payload);
    expect(model.floors.length).toBe(1);
    expect(model.stores.length).toBeGreaterThan(20);
    expect(model.origins.length).toBeGreaterThan(2);

    const origin = model.origins[0];
    const targetStore = model.stores.find((s) => s.kind === "loja" && s.door);
    expect(targetStore).toBeDefined();

    const route = compute3DRoute(payload, model, origin, targetStore!, { requireAccessible: false });
    expect(route.found).toBe(true);
    expect(route.distanceMeters).toBeGreaterThan(0);
    expect(route.walkMinutes).toBeGreaterThanOrEqual(1);
    expect(route.steps.length).toBeGreaterThanOrEqual(2);
    expect(route.activeWaypoints.length).toBeGreaterThanOrEqual(2);
  });

  it("filtra corretamente a programação de anúncios por dia da semana e faixa horária", () => {
    const totem: WayfindingTotem = {
      id: "totem-1",
      enterprise_id: "ent-1",
      node_id: null,
      code: "TOTEM-01",
      name: "Totem Central",
      location_description: "Praça Central",
      description: null,
      status: "online",
      orientation: "vertical",
      idle_timeout_seconds: 60,
      idle_animation: "fade",
      idle_headline: null,
      idle_media_url: null,
      ads_enabled: true,
      ad_item_ids: [],
      ad_advertisers: [],
      ad_schedule: [
        {
          id: "morning",
          title: "Café da Manhã",
          advertiser_name: "Starbucks",
          media_url: "/img/cafe.jpg",
          days_of_week: [1, 2, 3, 4, 5],
          start_time: "08:00",
          end_time: "12:00",
          active: true,
        },
        {
          id: "evening",
          title: "Sessão Noturna",
          advertiser_name: "Cinemark",
          media_url: "/img/cine.jpg",
          days_of_week: [1, 2, 3, 4, 5],
          start_time: "18:00",
          end_time: "23:00",
          active: true,
        },
      ],
      ad_display_format: "fullscreen_carousel",
      ad_rotation_seconds: 10,
      highlights: [],
      last_heartbeat_at: null,
    };

    // Quarta-feira às 10:30
    const morningSlides = resolveActiveTotemSlides(totem, [], new Date("2026-06-10T10:30:00"));
    expect(morningSlides.map((s) => s.title)).toEqual(["Café da Manhã"]);

    // Quarta-feira às 20:00
    const eveningSlides = resolveActiveTotemSlides(totem, [], new Date("2026-06-10T20:00:00"));
    expect(eveningSlides.map((s) => s.title)).toEqual(["Sessão Noturna"]);
  });
});
