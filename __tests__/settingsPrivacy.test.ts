import { stripDeviceSettings } from "../src/utils/syncMerge";
import {
  LEGACY_AI_KEY_FIELDS,
  stripLegacyAiKeyFields,
  stripLegacyAiKeysFromEnvelope,
} from "../src/utils/settingsPrivacy";

describe("legacy AI key settings privacy", () => {
  const legacyKeys = Object.fromEntries(LEGACY_AI_KEY_FIELDS.map((field) => [field, "test-secret"]));

  it("strips legacy provider keys from the settings sync payload but keeps unrelated settings", () => {
    const payload = {
      state: { ...legacyKeys, theme: "dark", aiHomeRecs: true },
      version: 1,
    };

    const synced = stripDeviceSettings(payload);

    for (const field of LEGACY_AI_KEY_FIELDS) expect(synced.state).not.toHaveProperty(field);
    expect(synced.state).toMatchObject({ theme: "dark", aiHomeRecs: true });
  });

  it("removes legacy keys from hydrated local state and backup envelopes", () => {
    const state = stripLegacyAiKeyFields({ ...legacyKeys, theme: "dark" });
    const backup = stripLegacyAiKeysFromEnvelope({ state: { ...legacyKeys, theme: "dark" }, version: 1 });

    for (const field of LEGACY_AI_KEY_FIELDS) {
      expect(state).not.toHaveProperty(field);
      expect((backup as { state: Record<string, unknown> }).state).not.toHaveProperty(field);
    }
    expect(state.theme).toBe("dark");
  });
});
