const { withAndroidManifest, withAppBuildGradle, withInfoPlist, withProjectBuildGradle } = require("@expo/config-plugins");

const PLAYABLE_AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav", "webm"];

/**
 * Configures native audio background playback permissions, Android media service & audio intent filters,
 * and iOS UTType/CFBundleDocumentTypes for "Open With GAAN" audio files.
 */
module.exports = function withGaanMedia(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    const usesPermissions = manifest.manifest["uses-permission"] || [];
    const required = [
      "android.permission.INTERNET",
      "android.permission.FOREGROUND_SERVICE",
      "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      "android.permission.WAKE_LOCK",
      "android.permission.MODIFY_AUDIO_SETTINGS",
      "android.permission.READ_MEDIA_AUDIO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.BLUETOOTH_CONNECT",
    ];
    for (const perm of required) {
      if (!usesPermissions.some((p) => p.$?.["android:name"] === perm)) {
        usesPermissions.push({ $: { "android:name": perm } });
      }
    }
    manifest.manifest["uses-permission"] = usesPermissions;

    const application = manifest.manifest.application?.[0];
    if (application) {
      // Ensure Android notification media service is declared
      application.service = application.service || [];
      const serviceName = "expo.modules.gaanaudio.GaanPlaybackService";
      if (!application.service.some((s) => s.$?.["android:name"] === serviceName)) {
        application.service.push({
          $: {
            "android:name": serviceName,
            "android:foregroundServiceType": "mediaPlayback",
            "android:exported": "true",
          },
          "intent-filter": [
            {
              action: [
                { $: { "android:name": "androidx.media3.session.MediaSessionService" } },
                { $: { "android:name": "android.media.browse.MediaBrowserService" } },
              ],
            },
          ],
        });
      }
      const downloadServiceName = "expo.modules.gaanaudio.GaanDownloadService";
      if (!application.service.some((s) => s.$?.["android:name"] === downloadServiceName)) {
        application.service.push({
          $: {
            "android:name": downloadServiceName,
            "android:foregroundServiceType": "dataSync",
            "android:exported": "false",
          },
        });
      }

      const mainActivity = application.activity?.find(
        (a) => a.$?.["android:name"] === ".MainActivity"
      );
      if (mainActivity) {
        mainActivity.$["android:launchMode"] = "singleTask";
        mainActivity["intent-filter"] = mainActivity["intent-filter"] || [];

        const hasAudioView = mainActivity["intent-filter"].some((f) =>
          f.data?.some((d) => d.$?.["android:mimeType"] === "audio/*")
        );
        if (!hasAudioView) {
          mainActivity["intent-filter"].push({
            action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
            category: [
              { $: { "android:name": "android.intent.category.DEFAULT" } },
              { $: { "android:name": "android.intent.category.BROWSABLE" } },
            ],
            data: [
              { $: { "android:scheme": "file" } },
              { $: { "android:scheme": "content" } },
              { $: { "android:mimeType": "audio/*" } },
            ],
          });
        }
      }
    }
    return cfg;
  });

  config = withInfoPlist(config, (cfg) => {
    const plist = cfg.modResults;
    const bgModes = Array.isArray(plist.UIBackgroundModes) ? plist.UIBackgroundModes : [];
    if (!bgModes.includes("audio")) bgModes.push("audio");
    plist.UIBackgroundModes = bgModes;
    plist.LSSupportsOpeningDocumentsInPlace = true;
    plist.UIFileSharingEnabled = true;

    const docTypes = Array.isArray(plist.CFBundleDocumentTypes) ? plist.CFBundleDocumentTypes : [];
    if (!docTypes.some((d) => d.CFBundleTypeName === "GAAN Audio File")) {
      docTypes.push({
        CFBundleTypeName: "GAAN Audio File",
        CFBundleTypeRole: "Viewer",
        LSHandlerRank: "Alternate",
        LSItemContentTypes: ["public.audio", "public.mp3", "public.mpeg-4-audio", "com.microsoft.waveform-audio"],
        CFBundleTypeExtensions: PLAYABLE_AUDIO_EXTENSIONS,
      });
    }
    plist.CFBundleDocumentTypes = docTypes;
    return cfg;
  });

  config = withProjectBuildGradle(config, (cfg) => {
    const marker = "// [gaan-windows-cmake-maxpath]";
    if (!cfg.modResults.contents.includes(marker)) {
      cfg.modResults.contents += `
${marker}
subprojects { subproject ->
  subproject.plugins.withId("com.android.library") {
    def androidExt = subproject.extensions.findByName("android")
    if (androidExt != null) {
      androidExt.externalNativeBuild.cmake.buildStagingDirectory = new File(rootDir, "c/" + Integer.toHexString(subproject.name.hashCode()))
      androidExt.defaultConfig.externalNativeBuild.cmake.arguments("-DCMAKE_OBJECT_PATH_MAX=248")
    }
  }
}
`;
    }
    return cfg;
  });

  config = withAppBuildGradle(config, (cfg) => {
    const marker = "// [gaan-windows-app-cmake]";
    if (!cfg.modResults.contents.includes(marker)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /namespace ['"]com\.gaan\.music['"]/,
        `${marker}\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory = new File(rootDir.parentFile, ".c")\n        }\n    }\n    namespace 'com.gaan.music'`
      );
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /versionName "([^"]+)"/,
        `versionName "$1"\n        externalNativeBuild {\n            cmake {\n                arguments("-DCMAKE_OBJECT_PATH_MAX=254")\n            }\n        }`
      );
    }
    return cfg;
  });

  return config;
};
