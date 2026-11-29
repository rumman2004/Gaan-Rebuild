/**
 * Audio Output Snapshot & Disappearance Detection — ported from SOURCE src/lib/audio-output.ts.
 * Also maps native AudioOutputDevice entries to OutputDeviceChoice for mobile route pickers.
 */
import type { AudioOutputDevice } from "../services/audioBridge";

export interface OutputSnapshot {
  defaultGroup: string | null;
  selectedGroup: string | null;
  physicalGroups: string[];
}

export interface DeviceInfoLike {
  kind: string;
  deviceId: string;
  groupId: string;
  label?: string;
}

export interface OutputDeviceChoice {
  deviceId: string;
  label: string;
  isDefault: boolean;
  activeDefault?: boolean;
  type?: AudioOutputDevice["type"];
}

export function snapshotOutputs(devices: readonly DeviceInfoLike[], selectedSinkId = ""): OutputSnapshot {
  let defaultGroup: string | null = null;
  let selectedGroup: string | null = null;
  const physicalGroups: string[] = [];
  for (const d of devices) {
    if (d.kind !== "audiooutput") continue;
    if (d.deviceId === "default") {
      defaultGroup = d.groupId || null;
    } else if (d.deviceId !== "communications" && d.groupId && !physicalGroups.includes(d.groupId)) {
      physicalGroups.push(d.groupId);
    }
    if (selectedSinkId && d.deviceId === selectedSinkId) selectedGroup = d.groupId || null;
  }
  return { defaultGroup, selectedGroup: selectedSinkId ? selectedGroup : defaultGroup, physicalGroups };
}

export type OutputChangeAction = "pause" | "none";

export function outputChangeAction(
  prev: OutputSnapshot | null,
  next: OutputSnapshot,
  playing: boolean,
  selectedSinkId = ""
): OutputChangeAction {
  if (!playing || !prev) return "none";
  const heard = selectedSinkId ? prev.selectedGroup : prev.defaultGroup;
  if (!heard) return "none";
  return next.physicalGroups.includes(heard) ? "none" : "pause";
}

export function deviceChoices(devices: readonly DeviceInfoLike[]): OutputDeviceChoice[] {
  let defaultGroup: string | null = null;
  for (const d of devices) {
    if (d.kind === "audiooutput" && d.deviceId === "default") {
      defaultGroup = d.groupId || null;
      break;
    }
  }
  const choices: OutputDeviceChoice[] = [{ deviceId: "", label: "System default", isDefault: true, activeDefault: true }];
  const seen = new Set<string>();
  let unnamed = 0;
  for (const d of devices) {
    if (d.kind !== "audiooutput") continue;
    if (d.deviceId === "default" || d.deviceId === "communications" || !d.deviceId) continue;
    const dedupeKey = d.groupId || d.deviceId;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const label = d.label?.trim();
    choices.push({
      deviceId: d.deviceId,
      label: label || `Speaker ${++unnamed}`,
      isDefault: false,
      activeDefault: defaultGroup !== null && d.groupId === defaultGroup,
    });
  }
  return choices;
}

export function nativeDevicesToChoices(nativeDevices: readonly AudioOutputDevice[]): OutputDeviceChoice[] {
  const active = nativeDevices.find((d) => d.active);
  const choices: OutputDeviceChoice[] = [
    {
      deviceId: "",
      label: "System default",
      isDefault: true,
      activeDefault: !active || active.id === "default",
    },
  ];
  for (const d of nativeDevices) {
    if (d.id === "default") continue;
    choices.push({
      deviceId: d.id,
      label: d.name,
      isDefault: false,
      activeDefault: d.active,
      type: d.type,
    });
  }
  return choices;
}
