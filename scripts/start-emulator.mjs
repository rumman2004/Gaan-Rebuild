/**
 * Direct Android Emulator launcher (`npm start`).
 * Boots the local Android emulator if needed, ensures the native `com.gaan.music`
 * build is installed (never Expo Go), forwards Metro port 8081 over ADB, starts
 * Metro, and deep-links straight into GAAN on the emulator.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_ID = "com.gaan.music";
const MAIN_ACTIVITY = "com.gaan.music/.MainActivity";
const METRO_PORT = Number(process.env.METRO_PORT || 8081);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function resolveSdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.platform === "win32" && process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Android", "Sdk")
      : null,
    process.platform === "darwin" ? path.join(os.homedir(), "Library", "Android", "sdk") : null,
    path.join(os.homedir(), "Android", "Sdk"),
  ].filter(Boolean);
  return candidates.find((dir) => fs.existsSync(dir)) ?? null;
}

function resolveTool(subpath, fallbackCmd) {
  const sdk = resolveSdkRoot();
  if (sdk) {
    const ext = process.platform === "win32" ? ".exe" : "";
    const full = path.join(sdk, `${subpath}${ext}`);
    if (fs.existsSync(full)) return full;
  }
  return fallbackCmd;
}

const ADB = resolveTool(path.join("platform-tools", "adb"), "adb");
const EMULATOR = resolveTool(path.join("emulator", "emulator"), "emulator");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runAdb(args) {
  return execFileSync(ADB, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function listOnlineDevices() {
  const out = runAdb(["devices"]);
  return out
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && parts[1] === "device")
    .map(([serial]) => serial);
}

function isBootCompleted(serial) {
  try {
    return runAdb(["-s", serial, "shell", "getprop", "sys.boot_completed"]) === "1";
  } catch {
    return false;
  }
}

async function ensureEmulatorSerial() {
  const running = listOnlineDevices().find((s) => s.startsWith("emulator-"));
  if (running) {
    while (!isBootCompleted(running)) await sleep(1000);
    return running;
  }

  let avds = [];
  try {
    const raw = execFileSync(EMULATOR, ["-list-avds"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    avds = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("INFO"));
  } catch {
    avds = [];
  }

  if (avds.length > 0) {
    const avd = avds[0];
    console.log(`[GAAN] Booting Android emulator '${avd}'...`);
    spawn(EMULATOR, ["-avd", avd], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    }).unref();

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const emu = listOnlineDevices().find((s) => s.startsWith("emulator-"));
      if (emu && isBootCompleted(emu)) return emu;
      await sleep(1500);
    }
    throw new Error(`Timed out waiting for Android emulator '${avd}' to finish booting.`);
  }

  const anyDevice = listOnlineDevices()[0];
  if (anyDevice) return anyDevice;
  throw new Error(
    "No Android emulator AVDs found. Create one in Android Studio Device Manager and re-run `npm start`."
  );
}

function hasInstalledApp(serial) {
  try {
    const out = runAdb(["-s", serial, "shell", "pm", "list", "packages", APP_ID]);
    return out.split(/\r?\n/).some((line) => line.trim() === `package:${APP_ID}`);
  } catch {
    return false;
  }
}

function ensureAppInstalled(serial) {
  if (hasInstalledApp(serial)) return;

  const debugApk = path.join(REPO_ROOT, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk");
  if (fs.existsSync(debugApk)) {
    console.log(`[GAAN] Installing debug APK onto ${serial}...`);
    execFileSync(ADB, ["-s", serial, "install", "-r", debugApk], { stdio: "inherit" });
    return;
  }

  console.log(`[GAAN] Building and installing native Android app (${APP_ID}) onto ${serial}...`);
  const androidDir = path.join(REPO_ROOT, "android");
  const gradlew = path.join(androidDir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
  const res = spawnSync(gradlew, ["app:installDebug", "-x", "lint"], {
    cwd: androidDir,
    env: { ...process.env, ANDROID_SERIAL: serial },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    throw new Error(`Failed to install ${APP_ID} on ${serial} (exit ${res.status ?? 1}).`);
  }
}

function fetchText(urlPath, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${METRO_PORT}${urlPath}`, (res) => {
      // Drain only enough to confirm status cleanly without buffering huge bundles forever
      let head = "";
      res.on("data", (chunk) => {
        if (head.length < 512) head += String(chunk);
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, head }));
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve({ status: 0, head: "" });
    });
    req.on("error", () => resolve({ status: 0, head: "" }));
  });
}

async function isMetroRunning() {
  const { status, head } = await fetchText("/status", 1000);
  return status === 200 && head.includes("packager-status:running");
}

async function isBundleReady() {
  const { status } = await fetchText(
    "/index.ts.bundle?platform=android&dev=true&hot=false&lazy=true",
    120_000
  );
  return status === 200;
}

async function waitForMetro(timeoutMs = 240_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isMetroRunning()) break;
    await sleep(600);
  }
  console.log("[GAAN] Warming Metro JS bundle before launching app...");
  while (Date.now() < deadline) {
    if (await isBundleReady()) return true;
    await sleep(1500);
  }
  return false;
}

function launchAppOnEmulator(serial) {
  runAdb(["-s", serial, "reverse", `tcp:${METRO_PORT}`, `tcp:${METRO_PORT}`]);
  try {
    runAdb(["-s", serial, "shell", "am", "force-stop", APP_ID]);
  } catch {
    /* ignore if not running */
  }
  const url = encodeURIComponent(`http://localhost:${METRO_PORT}`);
  execFileSync(
    ADB,
    [
      "-s",
      serial,
      "shell",
      "am",
      "start",
      "-W",
      "-a",
      "android.intent.action.VIEW",
      "-d",
      `gaan://expo-development-client/?url=${url}`,
      MAIN_ACTIVITY,
    ],
    { stdio: "inherit" }
  );
}

async function main() {
  const serial = await ensureEmulatorSerial();
  console.log(`[GAAN] Using Android target: ${serial}`);
  ensureAppInstalled(serial);
  runAdb(["-s", serial, "reverse", `tcp:${METRO_PORT}`, `tcp:${METRO_PORT}`]);

  const alreadyUp = await isMetroRunning();
  if (alreadyUp) {
    console.log(`[GAAN] Metro already running on port ${METRO_PORT}; checking bundle readiness...`);
    if (!(await isBundleReady())) {
      throw new Error(
        `Existing Metro server on port ${METRO_PORT} returned an error. Stop it (Ctrl+C) and run 'npm run start:clear'.`
      );
    }
    launchAppOnEmulator(serial);
    return;
  }

  const extraArgs = process.argv.slice(2);
  const expoCli = path.join(REPO_ROOT, "node_modules", "expo", "bin", "cli");
  const metro = spawn(
    process.execPath,
    [expoCli, "start", "--dev-client", "--localhost", "--port", String(METRO_PORT), ...extraArgs],
    { cwd: REPO_ROOT, stdio: "inherit" }
  );

  let exited = false;
  metro.on("exit", (code) => {
    exited = true;
    process.exit(code ?? 0);
  });

  const forwardSignal = (sig) => {
    if (!exited) metro.kill(sig);
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  const ready = await waitForMetro();
  if (!exited && ready) {
    console.log(`[GAAN] Opening GAAN (${APP_ID}) on ${serial}...`);
    try {
      launchAppOnEmulator(serial);
    } catch (err) {
      console.warn("[GAAN] Failed to launch app automatically:", err instanceof Error ? err.message : err);
    }
  } else if (!exited) {
    console.warn("[GAAN] Metro did not become ready in time to auto-launch the emulator.");
  }
}

main().catch((err) => {
  console.error("[GAAN] Start failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
