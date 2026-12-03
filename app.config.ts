import type { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Gaan",
  slug: "gaan",
  version: "1.1.2",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  scheme: ["gaan", "bytune"],
  ios: {
    bundleIdentifier: "com.gaan.music",
    supportsTablet: true,
    infoPlist: {
      UIBackgroundModes: ["audio"],
      NSPhotoLibraryUsageDescription: "GAAN uses Photos access to save your GAAN Replay story cards and choose playlist covers.",
      NSPhotoLibraryAddUsageDescription: "GAAN saves generated 1080x1920 Replay Story images to your Photo Library.",
      NSAppleMusicUsageDescription: "GAAN allows you to organize and play local audio files on your device.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "com.gaan.music",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-foreground.png",
      backgroundColor: "#000000",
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
    "./plugins/withGaanMedia",
  ],
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.GAAN_SUPABASE_URL || "",
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || process.env.GAAN_SUPABASE_KEY || "",
    geminiApiKey: process.env.EXPO_PUBLIC_GEMINI_API_KEY || process.env.GEMINI_API_KEY || "",
    groqApiKey: process.env.EXPO_PUBLIC_GROQ_API_KEY || process.env.GROQ_API_KEY || "",
    nvidiaApiKey: process.env.EXPO_PUBLIC_NVIDIA_API_KEY || process.env.NVIDIA_API_KEY || "",
    nvidiaModel: process.env.EXPO_PUBLIC_NVIDIA_MODEL || process.env.NVIDIA_MODEL || "",
    openrouterApiKey: process.env.EXPO_PUBLIC_OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "",
    openrouterModel: process.env.EXPO_PUBLIC_OPENROUTER_MODEL || process.env.OPENROUTER_MODEL || "",
    cohereApiKey: process.env.EXPO_PUBLIC_COHERE_API_KEY || process.env.COHERE_API_KEY || "",
    openaiApiKey: process.env.EXPO_PUBLIC_OPENAI_API_KEY || process.env.OPENAI_API_KEY || "",
    openaiBaseUrl: process.env.EXPO_PUBLIC_OPENAI_BASE_URL || process.env.OPENAI_BASE_URL || "",
    openaiModel: process.env.EXPO_PUBLIC_OPENAI_MODEL || process.env.OPENAI_MODEL || "",
  },
});
