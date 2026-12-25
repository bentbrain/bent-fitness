// The Health purpose strings in the app's Info.plist, shared by the config
// plugin and the artifact check.

/** Shown when the app asks to read Health data. */
const shareDescription =
  "byo.fitness sends the nutrition, weigh-ins, strength sessions, runs and walks you choose to your account. Workout details can include heart rate, steps, running form, effort and altitude. Route locations stay on your iPhone.";

/** Shown when you turn on saving to Apple Health. */
const updateDescription =
  "byo.fitness saves the nutrition, weigh-ins, runs and strength workouts you choose from your account, including entries you log on the web or with an assistant.";

module.exports = { shareDescription, updateDescription };
