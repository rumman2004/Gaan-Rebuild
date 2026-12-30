import {
  DISCORD_APP_ID,
  GAAN_APP_NAME,
  GAAN_ICON_URL,
  GAAN_WEBSITE_URL,
  buildGatewayIdentifyPayload,
  buildGatewayPresencePayload,
  normalizeDiscordConfig,
  sanitizeExtractedToken,
  sanitizeHttpUrl,
} from "../discord";
import type { Track } from "../../types";

describe("Discord Rich Presence (Gaan Mobile)", () => {
  it("buildGatewayIdentifyPayload omits intents for user tokens", () => {
    const identify = buildGatewayIdentifyPayload("user-token-value", "iOS");
    const d = identify.d as Record<string, unknown>;
    expect(identify.op).toBe(2);
    expect(d.token).toBe("user-token-value");
    expect(d.intents).toBeUndefined();
    expect(d.capabilities).toBe(69680);
  });

  it("buildGatewayPresencePayload uses Gaan branding, string application_id, and resolved assets", () => {
    const track: Track = {
      id: "dQw4w9WgXcQ",
      title: "Never Gonna Give You Up",
      artist: "Rick Astley",
      album: "Whenever You Need Somebody",
      duration: 213,
      thumb: "https://lh3.googleusercontent.com/cover.jpg",
    };
    const assets = new Map<string, string>([
      [track.thumb, "mp:external/cover"],
      [GAAN_ICON_URL, "mp:external/gaan"],
    ]);
    const payload = buildGatewayPresencePayload(
      { track, playing: true, positionSec: 20, updatedAtMs: 1_700_000_020_000 },
      normalizeDiscordConfig(),
      assets,
    );
    const act = (payload.d as { activities: Array<Record<string, unknown>> }).activities[0];
    expect(act.application_id).toBe(DISCORD_APP_ID);
    expect(typeof act.application_id).toBe("string");
    expect(act.name).toBe(GAAN_APP_NAME);
    expect(act.type).toBe(2);
    expect(act.details).toBe("Never Gonna Give You Up");
    expect(act.state).toBe("Rick Astley");
    expect(act.assets).toMatchObject({
      large_image: "mp:external/cover",
      small_image: "mp:external/gaan",
      small_text: "Gaan",
    });
    expect(act.buttons).toEqual(["Listen on YouTube Music", "Go to Gaan"]);
    expect((act.metadata as { button_urls: string[] }).button_urls).toEqual([
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
      GAAN_WEBSITE_URL,
    ]);
  });

  it("clears activities when paused and showWhenPaused is disabled", () => {
    const track: Track = {
      id: "local:123",
      title: "Local Track",
      artist: "Independent",
      duration: 120,
      thumb: "",
    };
    const payload = buildGatewayPresencePayload(
      { track, playing: false, positionSec: 15, updatedAtMs: 1_700_000_015_000 },
      normalizeDiscordConfig({ showWhenPaused: false }),
      new Map(),
    );
    expect((payload.d as { activities: unknown[] }).activities).toEqual([]);
  });

  it("sanitizes extracted tokens and HTTP URLs safely", () => {
    expect(sanitizeExtractedToken('  "abcdefghijklmnopqrstuvwxyz.123456"  ')).toBe(
      "abcdefghijklmnopqrstuvwxyz.123456",
    );
    expect(sanitizeExtractedToken("short")).toBe("");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("https://gaan.website/logo.png")).toBe("https://gaan.website/logo.png");
    expect(sanitizeHttpUrl(GAAN_WEBSITE_URL)).toBe(`${GAAN_WEBSITE_URL}/`);
  });
});
