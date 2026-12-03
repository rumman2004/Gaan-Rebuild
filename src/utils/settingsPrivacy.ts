export const LEGACY_AI_KEY_FIELDS = [
  "geminiApiKey",
  "groqApiKey",
  "nvidiaApiKey",
  "openrouterApiKey",
  "cohereApiKey",
  "openaiApiKey",
] as const;

export const LEGACY_AI_PROVIDER_FIELDS = [
  "aiProvider",
  "nvidiaModel",
  "openrouterModel",
  "openaiBaseUrl",
  "openaiModel",
] as const;

export const REMOVED_AI_SETTINGS_FIELDS = [
  ...LEGACY_AI_KEY_FIELDS,
  ...LEGACY_AI_PROVIDER_FIELDS,
] as const;

export function stripRemovedAiSettings<T extends object>(value: T): T {
  const clean = { ...value } as Record<string, unknown>;
  for (const field of REMOVED_AI_SETTINGS_FIELDS) delete clean[field];
  return clean as T;
}

export function stripRemovedAiSettingsFromEnvelope(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const envelope = value as Record<string, unknown>;
  const state = envelope.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) return value;
  return { ...envelope, state: stripRemovedAiSettings(state) };
}
