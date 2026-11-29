/**
 * GAAN v1 Backup Export / Import — mobile port of SOURCE electron/backup.ts.
 * Exact desktop JSON schema { app: "GAAN", version: 1, exportedAt, settings, library, player, recentSearches, listening }.
 */
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { MonthBucket } from "../types";
import {
  envelope,
  searchesFromBackup,
  searchesToBackup,
  settingsFromBackup,
  settingsToBackup,
  storeEnvelopeFromBackup,
} from "../utils/backupTransfer";
import * as stats from "./stats";
import { readData, serializeData, writeData } from "./storage";

const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export interface BackupFile {
  app: string;
  version: number;
  exportedAt: string;
  settings: Record<string, unknown>;
  library: unknown;
  player: unknown;
  recentSearches: unknown;
  listening: MonthBucket[];
}

export async function backupExport(): Promise<{ path?: string; cancelled?: boolean }> {
  const now = new Date();
  const [settings, library, player, recentSearches] = await Promise.all([
    readData("settings"),
    readData("library"),
    readData("player"),
    readData("recent-searches"),
  ]);
  const doc: BackupFile = {
    app: "GAAN",
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    settings: settingsToBackup(settings),
    library,
    player,
    recentSearches: searchesToBackup(recentSearches),
    listening: stats.exportAll(),
  };

  const stamp = now.toISOString().slice(0, 10);
  const outFile = new File(Paths.cache, `GAAN-backup-${stamp}.json`);
  await outFile.write(JSON.stringify(doc, null, 2));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(outFile.uri, {
      mimeType: "application/json",
      dialogTitle: "Export GAAN backup",
      UTI: "public.json",
    });
  }
  return { path: outFile.uri };
}

export async function backupImport(
  onStoreImported?: (names: string[]) => void
): Promise<{ restored?: boolean; cancelled?: boolean; months?: number }> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/plain", "*/*"],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (picked.canceled || !picked.assets?.length) return { cancelled: true };

  const asset = picked.assets[0];
  if (typeof asset.size === "number" && asset.size > MAX_BACKUP_BYTES) {
    throw new Error("That backup file is too large to import");
  }

  let raw: unknown;
  try {
    const file = new File(asset.uri);
    const text = await file.text();
    if (text.length > MAX_BACKUP_BYTES) throw new Error("Too large");
    raw = JSON.parse(text);
  } catch {
    throw new Error("That doesn't look like a GAAN backup");
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("That doesn't look like a GAAN backup");
  }
  const doc = raw as Record<string, unknown>;
  if (doc.app !== "GAAN") throw new Error("That backup is from another app");
  if (typeof doc.version !== "number" || doc.version > BACKUP_VERSION) {
    throw new Error("That backup was written by a newer version of GAAN");
  }

  const nextLibrary = doc.library != null ? storeEnvelopeFromBackup(doc.library, "library") : null;
  const nextPlayer = doc.player != null ? storeEnvelopeFromBackup(doc.player, "player") : null;

  return serializeData(async () => {
    const currentSettings = await readData("settings");
    const nextSettings = settingsFromBackup(doc.settings, currentSettings);
    await writeData("settings", envelope(nextSettings));

    const updated = ["settings"];
    if (nextLibrary) {
      await writeData("library", nextLibrary);
      updated.push("library");
    }
    if (nextPlayer) {
      await writeData("player", nextPlayer);
      updated.push("player");
    }
    if (doc.recentSearches != null) {
      await writeData("recent-searches", envelope({ searches: searchesFromBackup(doc.recentSearches) }));
      updated.push("recent-searches");
    }

    let months = 0;
    if (Array.isArray(doc.listening)) {
      const buckets = (doc.listening as unknown[])
        .filter((b): b is MonthBucket => !!b && typeof b === "object" && typeof (b as MonthBucket).month === "string")
        .slice(0, 36);
      stats.importAll(buckets);
      months = buckets.length;
      updated.push("listening-history");
    }

    onStoreImported?.(updated);
    return { restored: true, months };
  });
}
