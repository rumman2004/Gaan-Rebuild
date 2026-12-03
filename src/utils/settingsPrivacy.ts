export const LEGACY_AI_KEY_FIELDS = [
  "geminiApiKey",
  "groqApiKey",
  "nvidiaApiKey",
  "openrouterApiKey",
  "cohereApiKey",
  "openaiApiKey",
] as const;

export function stripLegacyAiKeyFields<T extends object>(value: T): T {
  const clean = { ...value } as Record<string, unknown>;
  for (const field of LEGACY_AI_KEY_FIELDS) delete clean[field];
  return clean as T;
}

export function stripLegacyAiKeysFromEnvelope(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const envelope = value as Record<string, unknown>;
  const state = envelope.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) return value;
  return { ...envelope, state: stripLegacyAiKeyFields(state) };
}
