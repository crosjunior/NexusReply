import { describe, expect, it } from "vitest";
import {
  GLOBAL_ADMIN_MODULES,
  GLOBAL_MODULE_BY_HREF,
  getEnabledGlobalModules,
  isGlobalModuleEnabled,
} from "./global-modules";

describe("workspace global-modules", () => {
  it("mantém Relacionamento, Mapa e Plantas e Landing Institucional desativados por padrão para todas as empresas", () => {
    expect(GLOBAL_ADMIN_MODULES.map((m) => m.key)).toEqual([
      "maps_and_plants",
      "institutional_landing",
      "relationship",
    ]);
    expect(GLOBAL_MODULE_BY_HREF["/app/maps"]).toBe("maps_and_plants");
    expect(GLOBAL_MODULE_BY_HREF["/app/site-builder"]).toBe("institutional_landing");
    expect(GLOBAL_MODULE_BY_HREF["/app/tickets"]).toBe("relationship");
    expect(GLOBAL_MODULE_BY_HREF["/app/queues"]).toBe("relationship");
    expect(GLOBAL_MODULE_BY_HREF["/app/templates"]).toBe("relationship");
    expect(GLOBAL_MODULE_BY_HREF["/app/inbox?area=relationship"]).toBe("relationship");
    expect(GLOBAL_MODULE_BY_HREF["/app/inbox?area=public"]).toBe("relationship");

    for (const m of GLOBAL_ADMIN_MODULES) {
      expect(isGlobalModuleEnabled(undefined, m.key)).toBe(false);
      expect(isGlobalModuleEnabled(null, m.key)).toBe(false);
      expect(isGlobalModuleEnabled({}, m.key)).toBe(false);
      expect(isGlobalModuleEnabled({ features: { [m.key]: true } }, m.key)).toBe(false);
    }
  });

  it("ativa estritamente quando settings.modules[key] === true e isola entre empresas", () => {
    const wsA = {
      modules: { relationship: false, maps_and_plants: true, institutional_landing: false },
    };
    const wsB = {
      modules: { relationship: true, maps_and_plants: "true", institutional_landing: true },
    };

    expect(getEnabledGlobalModules(wsA)).toEqual({
      relationship: false,
      maps_and_plants: true,
      institutional_landing: false,
    });
    expect(getEnabledGlobalModules(wsB)).toEqual({
      relationship: true,
      maps_and_plants: false,
      institutional_landing: true,
    });
  });
});
