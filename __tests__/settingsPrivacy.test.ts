import { stripDeviceSettings } from "../src/utils/syncMerge";
import {
  LEGACY_AI_KEY_FIELDS,
  LEGACY_AI_PROVIDER_FIELDS,
  stripRemovedAiSettings,
  stripRemovedAiSettingsFromEnvelope,
} from "../src/utils/settingsPrivacy";

describe("obsolete AI settings privacy", () => {
  const legacyKeys = Object.fromEntries(LEGACY_AI_KEY_FIELDS.map((field) => [field, "test-secret"]));
  const legacyProviderSettings = Object.fromEntries(LEGACY_AI_PROVIDER_FIELDS.map((field) => [field, "old-provider-setting"]));

  it("strips provider keys and preferences from the settings sync payload but keeps unrelated settings", () => {
    const payload = {
      state: { ...legacyKeys, ...legacyProviderSettings, theme: "dark", aiHomeRecs: true },
      version: 1,
    };

    const synced = stripDeviceSettings(payload);

    for (const field of [...LEGACY_AI_KEY_FIELDS, ...LEGACY_AI_PROVIDER_FIELDS]) {
      expect(synced.state).not.toHaveProperty(field);
    }
    expect(synced.state).toMatchObject({ theme: "dark", aiHomeRecs: true });
  });

  it("removes obsolete provider settings from hydrated local state and backup envelopes", () => {
    const obsolete = { ...legacyKeys, ...legacyProviderSettings };
    const state = stripRemovedAiSettings({ ...obsolete, theme: "dark" });
    const backup = stripRemovedAiSettingsFromEnvelope({ state: { ...obsolete, theme: "dark" }, version: 1 });

    for (const field of [...LEGACY_AI_KEY_FIELDS, ...LEGACY_AI_PROVIDER_FIELDS]) {
      expect(state).not.toHaveProperty(field);
      expect((backup as { state: Record<string, unknown> }).state).not.toHaveProperty(field);
    }
    expect(state.theme).toBe("dark");
  });
});
