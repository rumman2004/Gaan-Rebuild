import type { ExpoConfig, ConfigContext } from "expo/config";
import pkg from "./package.json";

const [versionMajor = 0, versionMinor = 0, versionPatch = 0] = pkg.version.split(".").map(Number);
const androidVersionCode = versionMajor * 1_000_000 + versionMinor * 1_000 + versionPatch;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Gaan",
  slug: "gaan",
  version: pkg.version,
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  scheme: ["gaan", "bytune"],
  ios: {
    bundleIdentifier: "com.gaan.music",
    deploymentTarget: "16.4",
    supportsTablet: true,
    infoPlist: {
      UIBackgroundModes: ["audio"],
      NSPhotoLibraryUsageDescription: "GAAN uses Photos access to save your GAAN Replay story cards, set your profile picture, and choose playlist covers.",
      NSPhotoLibraryAddUsageDescription: "GAAN saves generated 1080x1920 Replay Story images to your Photo Library.",
      NSCameraUsageDescription: "GAAN uses the Camera when you choose to take a new profile photo.",
      NSAppleMusicUsageDescription: "GAAN allows you to organize and play local audio files on your device.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "com.gaan.music",
    versionCode: androidVersionCode,
    permissions: ["REQUEST_INSTALL_PACKAGES"],
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-foreground.png",
      backgroundImage: "./assets/adaptive-background.png",
      backgroundColor: "#1C0119",
    },
    predictiveBackGestureEnabled: true,
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: false,
        data: [{ scheme: "gaan" }, { scheme: "bytune" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  plugins: [
    "expo-secure-store",
    "expo-sharing",
    "expo-web-browser",
    "expo-image",
    "expo-video",
    "expo-asset",
    [
      "expo-splash-screen",
      {
        image: "./assets/splash-icon.png",
        backgroundColor: "#000000",
        resizeMode: "contain",
        imageWidth: 160,
      },
    ],
    [
      "expo-media-library",
      {
        photosPermission: "Allow GAAN to access Photos when importing artwork or saving Replay cards.",
        savePhotosPermission: "Allow GAAN to save 1080x1920 Replay Story PNG cards to your gallery.",
        isAccessMediaLocationEnabled: false,
      },
    ],
    [
      "expo-document-picker",
      {
        iCloudContainerEnvironment: "Production",
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: "Allow GAAN to access your Photos to choose a profile picture.",
        cameraPermission: "Allow GAAN to use the Camera to take a profile picture.",
      },
    ],
    [
      "expo-widgets",
      {
        enableAndroid: true,
        widgets: [
          {
            name: "GaanTurntable",
            displayName: "GAAN Turntable",
            description: "A turntable whose tonearm follows your song.",
            ios: {
              supportedFamilies: ["systemMedium"],
              initialLayout: "./src/widgets/GaanTurntableWidget.ios.tsx",
            },
            android: {
              minWidth: 250,
              minHeight: 110,
              targetCellWidth: 4,
              targetCellHeight: 2,
              resizeMode: "horizontal",
              initialLayout: "./src/widgets/GaanTurntableWidget.android.tsx",
            },
          },
          {
            name: "GaanRecord",
            displayName: "GAAN Record",
            description: "Tap the record to play or pause.",
            ios: {
              supportedFamilies: ["systemSmall", "systemLarge"],
              initialLayout: "./src/widgets/GaanRecordWidget.ios.tsx",
            },
            android: {
              minWidth: 110,
              minHeight: 110,
              targetCellWidth: 2,
              targetCellHeight: 2,
              resizeMode: "both",
              initialLayout: "./src/widgets/GaanRecordWidget.android.tsx",
            },
          },
          {
            name: "GaanCompact",
            displayName: "GAAN Compact",
            description: "Cover, progress and controls in a slim bar.",
            ios: {
              supportedFamilies: ["systemMedium"],
              // The cover circle bleeds off the left edge, so the widget manages its own padding.
              contentMarginsDisabled: true,
              initialLayout: "./src/widgets/GaanCompactWidget.ios.tsx",
            },
            android: {
              minWidth: 250,
              minHeight: 110,
              targetCellWidth: 4,
              targetCellHeight: 2,
              resizeMode: "horizontal",
              initialLayout: "./src/widgets/GaanCompactWidget.android.tsx",
            },
          },
        ],
      },
    ],
    "./plugins/withGaanMedia",
  ],
  extra: {
    supabaseUrl: process.env.GAAN_SUPABASE_URL || "",
    supabaseAnonKey: process.env.GAAN_SUPABASE_KEY || "",
    youtubePoTokenApiKey: process.env.GAAN_YOUTUBE_API_KEY || "",
  },
});
