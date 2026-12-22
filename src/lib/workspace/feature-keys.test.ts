import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEATURE_CONFIG,
  WORKSPACE_FEATURES,
  getFeatureConfig,
  isFeatureEnabled,
  type WorkspaceFeatureKey,
} from "./feature-keys";

describe("workspace feature-keys", () => {
  it("nasce com todas as chaves desligadas por padrão e todas as 14 chaves da evolução disponíveis", () => {
    expect(WORKSPACE_FEATURES.length).toBe(14);
    expect(WORKSPACE_FEATURES.some((f) => f.key === "proposals")).toBe(true);
    expect(WORKSPACE_FEATURES.some((f) => f.key === "calendar_integration")).toBe(true);
    expect(WORKSPACE_FEATURES.some((f) => f.key === "proactive_agents")).toBe(true);
    expect(WORKSPACE_FEATURES.some((f) => f.key === "brand_routing")).toBe(true);
    for (const f of WORKSPACE_FEATURES) {
      expect(f.available).toBe(true);
      expect(isFeatureEnabled(undefined, f.key)).toBe(false);
      expect(isFeatureEnabled(null, f.key)).toBe(false);
      expect(isFeatureEnabled({}, f.key)).toBe(false);
    }
  });

  it("retorna true somente quando settings.features[key] === true (estrito)", () => {
    const settings = {
      features: {
        bot_control_v2: true,
        optout_lgpd: "true",
        message_batching: 1,
        audio_transcription: false,
      },
    };

    expect(isFeatureEnabled(settings, "bot_control_v2")).toBe(true);
    expect(isFeatureEnabled(settings, "optout_lgpd")).toBe(false);
    expect(isFeatureEnabled(settings, "message_batching")).toBe(false);
    expect(isFeatureEnabled(settings, "audio_transcription")).toBe(false);
    expect(isFeatureEnabled(settings, "instagram_ai_agent")).toBe(false);
  });

  it("isola configurações entre ws-a e ws-b sem vazamento", () => {
    const allKeys: WorkspaceFeatureKey[] = WORKSPACE_FEATURES.map((f) => f.key);
    const wsASettings = {
      features: Object.fromEntries(allKeys.map((k) => [k, true])),
    };
    const wsBSettings = {};

    for (const k of allKeys) {
      expect(isFeatureEnabled(wsASettings, k)).toBe(true);
      expect(isFeatureEnabled(wsBSettings, k)).toBe(false);
    }
  });

  it("aplica defaults em getFeatureConfig e recupera de valores inválidos", () => {
    expect(getFeatureConfig(null)).toEqual(DEFAULT_FEATURE_CONFIG);
    expect(getFeatureConfig({})).toEqual(DEFAULT_FEATURE_CONFIG);

    const invalid = {
      feature_config: {
        auto_deal_pipeline_id: "   ",
        auto_deal_areas: [],
        bot_pause_hours: -5,
        optout_keywords: [123, ""],
        message_batching_delay_sec: "8",
        message_batching_max_sec: 0,
        transcription_provider: "whisper-local",
        mfa_required_profiles: "owner_only",
        no_reply_radar_minutes: 0,
        no_reply_radar_max_alerts: 99,
      },
    };
    expect(getFeatureConfig(invalid)).toEqual(DEFAULT_FEATURE_CONFIG);

    const valid = {
      feature_config: {
        auto_deal_pipeline_id: "pipe-1",
        auto_deal_areas: ["commercial", "relationship"],
        bot_pause_hours: 24,
        optout_keywords: ["SAIR", "DESCADASTRAR"],
        message_batching_delay_sec: 10,
        message_batching_max_sec: 40,
        transcription_provider: "openai",
        mfa_required_profiles: "admins_and_managers",
        no_reply_radar_minutes: 45,
        no_reply_radar_max_alerts: 4,
        proactive_dry_run: false,
        proactive_enforce_allowlist: false,
        proactive_max_per_hour: 50,
        proactive_quiet_start: "22:00",
        proactive_quiet_end: "07:30",
      },
    };
    expect(getFeatureConfig(valid)).toEqual({
      auto_deal_pipeline_id: "pipe-1",
      auto_deal_areas: ["commercial", "relationship"],
      bot_pause_hours: 24,
      optout_keywords: ["SAIR", "DESCADASTRAR"],
      message_batching_delay_sec: 10,
      message_batching_max_sec: 40,
      transcription_provider: "openai",
      mfa_required_profiles: "admins_and_managers",
      no_reply_radar_minutes: 45,
      no_reply_radar_max_alerts: 4,
      proactive_dry_run: false,
      proactive_enforce_allowlist: false,
      proactive_max_per_hour: 50,
      proactive_quiet_start: "22:00",
      proactive_quiet_end: "07:30",
    });
  });
});
