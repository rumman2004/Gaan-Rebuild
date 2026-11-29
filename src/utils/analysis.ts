/**
 * Track Analysis — ported from SOURCE src/lib/analysis.ts.
 * Pure JS ITU-R BS.1770-4 integrated loudness (LUFS), silent edge detection (-42 dBFS),
 * music onset detection, and autocorrelation/comb-filter beat grids (`analyseBuffer` &
 * `analyseInSlices`) plus native-accelerated `analyseTrack` cache for Android/iOS.
 */
import { analyzeTrackNative } from "../services/audioBridge";
import { localTrackUrl } from "../services/localLibrary";
import { resolveStream } from "../services/musicService";
import { useSettings, type StreamQuality } from "../store/settings";

const STREAM_MAX_KBPS: Record<StreamQuality, number | undefined> = {
  low: 64,
  medium: 128,
  high: 256,
  lossless: undefined,
};

const MAX_CACHE = 400;

export interface TrackAnalysis {
  head: number;
  tail: number;
  lufs: number | null;
  onset: number | null;
  intro: { bpm: number; at: number } | null;
  outro: { bpm: number; at: number } | null;
}

function onsetEnvelope(chans: Float32Array[], from: number, to: number, hop: number): Float32Array | null {
  const win = hop * 2;
  const frames = Math.floor((to - from - win) / hop);
  if (frames < 64) return null;
  const left = chans[0];
  const right = chans.length > 1 ? chans[1] : null;
  const onset = new Float32Array(frames - 1);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = from + f * hop;
    for (let i = base; i < base + win; i++) {
      const v = right ? (left[i] + right[i]) / 2 : left[i];
      sum += v * v;
    }
    const energy = Math.sqrt(sum / win);
    if (f > 0) onset[f - 1] = Math.max(0, energy - prev);
    prev = energy;
  }
  return onset;
}

function autocorrTempo(env: Float32Array, fps: number): { bpm: number; confidence: number } | null {
  let onsetMean = 0;
  for (let f = 0; f < env.length; f++) onsetMean += env[f];
  onsetMean = onsetMean / Math.max(1, env.length) || 1e-9;
  const onset = env.map((v) => v - onsetMean);

  const minLag = Math.floor((60 / 220) * fps);
  const maxLag = Math.ceil((60 / 50) * fps);
  let bestLag = 0;
  let bestVal = 0;
  let sumSq = 0;
  for (let f = 0; f < onset.length; f++) sumSq += onset[f] * onset[f];
  if (sumSq <= 0) return null;
  for (let lag = minLag; lag <= maxLag && lag < onset.length; lag++) {
    let dot = 0;
    for (let f = 0; f + lag < onset.length; f++) dot += onset[f] * onset[f + lag];
    const norm = (dot / Math.sqrt(sumSq * sumSq)) * onset.length;
    let bpm = (60 * fps) / lag;
    while (bpm < 85) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    const octaveWeight = bpm >= 85 && bpm <= 180 ? 1 : 0.55;
    const val = norm * octaveWeight;
    if (val > bestVal) {
      bestVal = val;
      bestLag = lag;
    }
  }
  if (!bestLag) return null;
  let bpm = (60 * fps) / bestLag;
  while (bpm < 85) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  const confidence = Math.min(1, Math.max(0, bestVal));
  if (confidence < 0.08) return null;
  return { bpm, confidence };
}

function musicOnset(chans: Float32Array[], sr: number, limitSec = 75): number | null {
  const win = Math.floor(sr * 0.5);
  const total = Math.min(chans[0].length, Math.floor(sr * limitSec));
  const windows = Math.floor(total / win);
  if (windows < 8) return null;
  const threshold = 0.055;
  const need = 4;
  let run = 0;
  const data = chans[0];
  const data2 = chans.length > 1 ? chans[1] : null;
  for (let w = 0; w < windows; w++) {
    let sum = 0;
    const base = w * win;
    for (let i = 0; i < win; i += 2) {
      const v = data2 ? (data[base + i] + data2[base + i]) / 2 : data[base + i];
      sum += v * v;
    }
    const rms = Math.sqrt((sum * 2) / win);
    if (rms > threshold) {
      run += 1;
      if (run >= need) return Math.max(0, (w - need + 1) * win) / sr;
    } else {
      run = 0;
    }
  }
  return null;
}

function highShelfCoefs(f0: number, dbGain: number, q: number, fs: number): number[] {
  const k = Math.tan((Math.PI * f0) / fs);
  const vh = Math.pow(10, dbGain / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;
  return [
    (vh + (vb * k) / q + k * k) / a0,
    (2 * (k * k - vh)) / a0,
    (vh - (vb * k) / q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ];
}

function highPassCoefs(f0: number, q: number, fs: number): number[] {
  const k = Math.tan((Math.PI * f0) / fs);
  const a0 = 1 + k / q + k * k;
  return [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
}

const BLOCK = 1 << 15;
const SLICE_MS = 4;

interface Weighing {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  z1: number;
  z2: number;
  acc: number;
  k: number;
  j: number;
  dn: number;
}

function weigh(
  d: Float32Array,
  from: number,
  to: number,
  f: number[],
  sub: number,
  energy: Float64Array,
  st: Weighing,
  edges: { first: number; last: number }
): void {
  const [b0, b1, b2, a1, a2, c0, c1, c2, d1, d2] = f;
  let { x1, x2, y1, y2, z1, z2, acc, k, j, dn } = st;
  let { first, last } = edges;
  for (let i = from; i < to; i++) {
    const s = d[i];
    if (s > 0.008 || s < -0.008) {
      if (i < first) first = i;
      if (i > last) last = i;
    }
    dn = -dn;
    const x0 = s + dn;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    const z0 = c0 * y0 + c1 * y1 + c2 * y2 - d1 * z1 - d2 * z2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    z2 = z1;
    z1 = z0;
    acc += z0 * z0;
    if (++k === sub) {
      energy[j++] += acc;
      acc = 0;
      k = 0;
    }
  }
  Object.assign(st, { x1, x2, y1, y2, z1, z2, acc, k, j, dn });
  Object.assign(edges, { first, last });
}

function beatGrid(
  chans: Float32Array[],
  sr: number,
  lo: number,
  hi: number,
  anchor: number,
  first: boolean
): { bpm: number; at: number } | null {
  const hop = Math.round(sr / 86);
  const from = Math.max(0, lo - 4 * hop);
  const env = onsetEnvelope(chans, from, Math.min(chans[0].length, hi + 4 * hop), hop);
  if (!env || !env.some((v) => v > 0)) return null;
  const fps = sr / hop;
  const coarse = autocorrTempo(env, fps);
  if (!coarse) return null;
  const p0 = (60 * fps) / coarse.bpm;
  let best = -1;
  let period = p0;
  let phase = 0;
  for (let step = -30; step <= 30; step++) {
    const p = p0 * (1 + step / 1000);
    for (let ph = 0; ph < p; ph++) {
      let sum = 0;
      let count = 0;
      for (let x = ph; x < env.length - 0.5; x += p) {
        sum += env[Math.round(x)];
        count++;
      }
      if (sum / count > best) {
        best = sum / count;
        period = p;
        phase = ph;
      }
    }
  }
  const a = (anchor - from) / hop - 2.5;
  const beat =
    phase + (first ? Math.ceil((a - 0.5 - phase) / period) : Math.ceil((a - phase) / period) - 1) * period;
  let at = beat;
  let peak = 0;
  for (let f = Math.max(0, Math.round(beat) - 2); f <= Math.min(env.length - 1, Math.round(beat) + 2); f++) {
    if (env[f] > peak) {
      peak = env[f];
      at = f;
    }
  }
  return { bpm: (60 * fps) / period, at: Math.max(0, (from + (at + 2.5) * hop) / sr) };
}

function* analysisSteps(channels: Float32Array[], sampleRate: number): Generator<void, TrackAnalysis, void> {
  const chans = channels.slice(0, 2);
  const sr = sampleRate;
  const n = chans[0].length;
  const f = [
    ...highShelfCoefs(1681.974450955533, 3.999843853973347, 0.7071752369554196, sr),
    ...highPassCoefs(38.13547087602444, 0.5003270373238773, sr),
  ];
  const sub = Math.floor(sr / 10);
  const energy = new Float64Array(Math.floor(n / sub));
  const edges = { first: n, last: -1 };
  for (const d of chans) {
    const st: Weighing = { x1: 0, x2: 0, y1: 0, y2: 0, z1: 0, z2: 0, acc: 0, k: 0, j: 0, dn: 1e-20 };
    for (let at = 0; at < n; at += BLOCK) {
      weigh(d, at, Math.min(n, at + BLOCK), f, sub, energy, st, edges);
      yield;
    }
  }
  const { first, last } = edges;
  const margin = Math.max(1, Math.floor(sr * 0.04));
  const headAt = last < 0 ? 0 : Math.max(0, first - margin);
  const endAt = last < 0 ? n : Math.min(n, last + margin + 1);

  const gatedMean = (floor: number): number => {
    let sum = 0;
    let count = 0;
    for (let b = 0; b + 4 <= energy.length; b++) {
      const z = (energy[b] + energy[b + 1] + energy[b + 2] + energy[b + 3]) / (4 * sub);
      if (z > floor) {
        sum += z;
        count++;
      }
    }
    return count ? sum / count : 0;
  };
  const absGate = Math.pow(10, (-70 + 0.691) / 10);
  const absMean = sr >= 8000 && n >= sr ? gatedMean(absGate) : 0;
  const lufs = absMean > 0 ? -0.691 + 10 * Math.log10(gatedMean(Math.max(absGate, absMean / 10))) : null;

  const span = Math.round(15 * sr);
  const onset = musicOnset(chans, sr);
  yield;
  const intro = beatGrid(chans, sr, headAt, Math.min(endAt, headAt + span), headAt, true);
  yield;
  const outro = beatGrid(chans, sr, Math.max(headAt, endAt - span), endAt, endAt, false);
  return { head: headAt / sr, tail: (n - endAt) / sr, lufs, onset, intro, outro };
}

export function analyseBuffer(channels: Float32Array[], sampleRate: number): TrackAnalysis {
  const steps = analysisSteps(channels, sampleRate);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

const nowMs = (): number => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());

function breathe(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function analyseInSlices(
  channels: Float32Array[],
  sampleRate: number,
  sliceMs = SLICE_MS
): Promise<TrackAnalysis> {
  const steps = analysisSteps(channels, sampleRate);
  for (;;) {
    const stop = nowMs() + sliceMs;
    for (;;) {
      const r = steps.next();
      if (r.done) return r.value;
      if (nowMs() >= stop) break;
    }
    await breathe();
  }
}

export interface SongRef {
  id: string;
  duration?: number;
  localPath?: string;
}

interface Job {
  track: SongRef;
  promise: Promise<TrackAnalysis | null>;
  resolve: (result: TrackAnalysis | null) => void;
}

const MAX_WAITING = 3;
const results = new Map<string, TrackAnalysis>();
const jobs = new Map<string, Job>();
const waiting: Job[] = [];
let draining = false;

export function peekAnalysis(id: string): TrackAnalysis | null {
  const hit = results.get(id);
  if (!hit) return null;
  results.delete(id);
  results.set(id, hit);
  return hit;
}

export function analyseTrack(track: SongRef): Promise<TrackAnalysis | null> {
  const hit = peekAnalysis(track.id);
  if (hit) return Promise.resolve(hit);
  const length = track.duration ?? 0;
  if (!(length >= 10 && length <= 20 * 60)) return Promise.resolve(null);
  const live = jobs.get(track.id);
  if (live) {
    const at = waiting.indexOf(live);
    if (at >= 0) waiting.push(...waiting.splice(at, 1));
    return live.promise;
  }
  let resolve!: (result: TrackAnalysis | null) => void;
  const promise = new Promise<TrackAnalysis | null>((r) => (resolve = r));
  const job: Job = { track, promise, resolve };
  jobs.set(track.id, job);
  waiting.push(job);
  while (waiting.length > MAX_WAITING) settleJob(waiting.shift()!, null);
  void drainJobs();
  return promise;
}

function settleJob(job: Job, result: TrackAnalysis | null): void {
  if (jobs.get(job.track.id) === job) jobs.delete(job.track.id);
  if (result) {
    results.set(job.track.id, result);
    if (results.size > MAX_CACHE) results.delete(results.keys().next().value!);
  }
  job.resolve(result);
}

async function drainJobs(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (waiting.length) {
      const job = waiting.shift()!;
      let result: TrackAnalysis | null = null;
      try {
        result = await runNativeAnalysis(job.track);
      } catch {
        /* analysis is best-effort */
      }
      settleJob(job, result);
    }
  } finally {
    draining = false;
  }
}

async function runNativeAnalysis(track: SongRef): Promise<TrackAnalysis | null> {
  const isLocal = Boolean(track.localPath || track.id.startsWith("local:"));
  const uri = isLocal
    ? track.localPath ?? localTrackUrl(track.id)
    : (await resolveStream(track.id, false, STREAM_MAX_KBPS[useSettings.getState().streamingQuality])).url;
  if (!uri) return null;
  return analyzeTrackNative(
    uri,
    isLocal ? {} : { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/125.0 Mobile" },
    track.duration ?? 0
  );
}
