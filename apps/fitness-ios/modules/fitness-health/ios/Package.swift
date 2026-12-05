// swift-tools-version: 6.0
// The sync engine's platform-independent core, built and tested on its own.
// The app compiles the same sources through FitnessHealth.podspec.
import PackageDescription

let package = Package(
  name: "FitnessHealthCore",
  platforms: [.iOS("16.4"), .macOS(.v14)],
  products: [
    .library(name: "FitnessHealthCore", targets: ["FitnessHealthCore"])
  ],
  targets: [
    .target(name: "FitnessHealthCore", path: "Core"),
    .testTarget(
      name: "FitnessHealthCoreTests",
      dependencies: ["FitnessHealthCore", "FitnessHealthTypes"],
      path: "Tests"
    ),
    // The Health type sets the app asks HealthKit about, checked on the real
    // types without a device.
    .target(
      name: "FitnessHealthTypes",
      path: "Platform/Types",
      swiftSettings: [.swiftLanguageMode(.v5)],
      linkerSettings: [.linkedFramework("HealthKit")]
    ),
  ]
)
