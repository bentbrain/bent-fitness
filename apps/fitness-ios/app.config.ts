import type { ExpoConfig } from "expo/config";
import { appSettings, resolveVariant } from "./src/config/variants.ts";

// Expo's TypeScript setup otherwise installs packages on start.
process.env.EXPO_NO_TYPESCRIPT_SETUP = "1";

const variant = resolveVariant(process.env.APP_VARIANT);
const settings = appSettings(variant, process.env);

const config: ExpoConfig = {
  name: settings.name,
  slug: "fitnessbentbuild",
  icon: "../../packages/fitness-contracts/assets/ket/icon.png",
  owner: "bentbuilds-team",
  version: "1.0.0",
  scheme: settings.scheme,
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  platforms: ["ios"],
  ios: {
    icon: {
      light: "../../packages/fitness-contracts/assets/ket/icon.png",
      dark: "../../packages/fitness-contracts/assets/ket/icon.png",
      tinted: "../../packages/fitness-contracts/assets/ket/icon-tinted.png",
    },
    bundleIdentifier: settings.bundleIdentifier,
    // The name on the Home Screen and in Settings. `name` keeps naming the Xcode project.
    infoPlist: { CFBundleDisplayName: settings.displayName, CFBundleName: settings.displayName },
    buildNumber: "1",
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
          NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
        },
      ],
      // Other Data Types covers the optional profile age and the iPhone name on the Health sync key.
      NSPrivacyCollectedDataTypes: [
        "NSPrivacyCollectedDataTypeName",
        "NSPrivacyCollectedDataTypeEmailAddress",
        "NSPrivacyCollectedDataTypeUserID",
        "NSPrivacyCollectedDataTypeDeviceID",
        "NSPrivacyCollectedDataTypeCustomerSupport",
        "NSPrivacyCollectedDataTypeOtherDataTypes",
        "NSPrivacyCollectedDataTypeHealth",
        "NSPrivacyCollectedDataTypeFitness",
        "NSPrivacyCollectedDataTypePhotosorVideos",
        "NSPrivacyCollectedDataTypeOtherUserContent",
      ].map((dataType) => ({
        NSPrivacyCollectedDataType: dataType,
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
      })),
    },
  },
  plugins: [
    [
      "expo-font",
      {
        // Share cards and the Flyover overlay set their text in Inter and Inter Display.
        fonts: ["Inter-Medium", "Inter-SemiBold", "Inter-Bold", "InterDisplay-Bold", "InterDisplay-ExtraBold"].map(
          (face) => `../../packages/fitness-contracts/assets/fonts/inter/${face}.ttf`,
        ),
      },
    ],
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-image-picker",
      {
        photosPermission: "byo.fitness adds the equipment photos you choose to your account.",
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    [
      "./modules/fitness-health/app.plugin.js",
      {
        fitnessOrigin: settings.fitnessOrigin,
        allowLocalNetworking: settings.allowLocalNetworking,
        instagramAppId: settings.instagramAppId,
      },
    ],
    "./modules/workout-activity/app.plugin.js",
    "./plugins/launch-screen.js",
  ],
  extra: {
    variant,
    fitnessOrigin: settings.fitnessOrigin,
    oauth: settings.oauth,
    eas: { projectId: "50ba8677-0be0-45a5-ac8c-ceff89d65696" },
  },
};

export default config;
