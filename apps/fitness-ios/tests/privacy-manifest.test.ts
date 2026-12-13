import { describe, expect, test } from "bun:test";
import config from "../app.config";

const manifest = config.ios?.privacyManifests;
const collected = manifest?.NSPrivacyCollectedDataTypes ?? [];

describe("privacy manifest", () => {
  test("declares each data type the app and Fitness account collect", () => {
    expect(collected.map((entry) => entry.NSPrivacyCollectedDataType).sort()).toEqual(
      [
        // Optional first and last name on the sign-up form.
        "NSPrivacyCollectedDataTypeName",
        // Account email, shown in Apple Health settings.
        "NSPrivacyCollectedDataTypeEmailAddress",
        // Account ID returned when the iPhone connects Apple Health.
        "NSPrivacyCollectedDataTypeUserID",
        // Installation ID sent when the iPhone connects Apple Health.
        "NSPrivacyCollectedDataTypeDeviceID",
        // Exercise illustration problem reports.
        "NSPrivacyCollectedDataTypeCustomerSupport",
        // Optional profile age and the iPhone name on the sync key.
        "NSPrivacyCollectedDataTypeOtherDataTypes",
        "NSPrivacyCollectedDataTypeHealth",
        "NSPrivacyCollectedDataTypeFitness",
        "NSPrivacyCollectedDataTypePhotosorVideos",
        "NSPrivacyCollectedDataTypeOtherUserContent",
      ].sort(),
    );
  });

  test("links every type to the account, for app functionality only, with no tracking", () => {
    expect(manifest?.NSPrivacyTracking).toBe(false);
    expect(manifest?.NSPrivacyTrackingDomains).toEqual([]);
    for (const entry of collected) {
      expect(entry.NSPrivacyCollectedDataTypeLinked).toBe(true);
      expect(entry.NSPrivacyCollectedDataTypeTracking).toBe(false);
      expect(entry.NSPrivacyCollectedDataTypePurposes).toEqual(["NSPrivacyCollectedDataTypePurposeAppFunctionality"]);
    }
  });
});
