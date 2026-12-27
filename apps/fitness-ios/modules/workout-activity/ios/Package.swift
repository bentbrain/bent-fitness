// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "FitnessRunProgress",
  platforms: [.macOS(.v14)],
  targets: [
    .target(
      name: "FitnessRunProgress",
      path: ".",
      exclude: [
        "Extension",
        "Module",
        "Tests",
        "WorkoutActivity.podspec",
        "Shared/FitnessPalette.swift",
        "Shared/LogbookMarks.swift",
        "Shared/WorkoutActivityAttributes.swift",
        "Watch/FitnessWatchApp.swift",
        "Watch/RunAltimeter.swift",
        "Watch/RunCues.swift",
        "Watch/RunEffortView.swift",
        "Watch/RunMirror.swift",
        "Watch/RunRoute.swift",
        "Watch/RunSpeech.swift",
        "Watch/RunWorkoutView.swift",
        "Watch/RunWorkout.swift",
        "Watch/StrengthFinishCheck.swift",
        "Watch/StrengthWorkout.swift",
        "Watch/WatchConnection.swift",
        "Watch/WatchLogbook.swift",
      ],
      sources: [
        "Watch/CueRoutes.swift", "Shared/CueFrame.swift",
        "Watch/RunEffort.swift", "Watch/RunElevation.swift", "Watch/RunIdle.swift", "Watch/RunProgress.swift",
        "Watch/RunSplits.swift",
        "Watch/RunStartCheck.swift", "Watch/RunStepCountdown.swift", "Watch/RunWeather.swift",
        "Watch/StrengthSessionState.swift", "Watch/WatchHold.swift", "Watch/WorkoutSnapshot.swift",
        "Shared/CueVoice.swift", "Shared/Logbook.swift", "Shared/TodaySnapshot.swift", "Shared/FoodRingLaps.swift",
      ]
    ),
    .testTarget(
      name: "FitnessRunProgressTests",
      dependencies: ["FitnessRunProgress"],
      path: "Tests"
    )
  ]
)
