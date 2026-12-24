import HealthKit
import SwiftUI
import WatchKit

let watchAccent = FitnessPalette.volt
let watchPrimaryInk = FitnessPalette.voltForeground

@main
struct FitnessWatchApp: App {
  @WKApplicationDelegateAdaptor private var delegate: FitnessWatchDelegate

  var body: some Scene {
    WindowGroup {
      WorkoutView(phone: .shared, run: delegate.run, strength: delegate.strength)
    }
  }
}

/// One shared HealthKit store across the Watch app to minimize XPC connections.
enum WatchHealthStore {
  static let shared = HKHealthStore()
}

@MainActor
final class FitnessWatchDelegate: NSObject, WKApplicationDelegate {
  let coordinator = WatchSessionCoordinator()
  let run: RunWorkout
  let strength: StrengthWorkout
  private let finishCheck = StrengthFinishCheck()
  private let health = WatchHealthStore.shared

  override init() {
    run = RunWorkout(coordinator: coordinator, health: WatchHealthStore.shared)
    strength = StrengthWorkout(coordinator: coordinator, health: WatchHealthStore.shared)
    super.init()
    strength.bind(to: .shared)
    finishCheck.bind(to: .shared, strength: strength)
  }

  func handleActiveWorkoutRecovery() {
    guard coordinator.begin(.recovering) else { return }
    Task {
      guard let workout = try? await health.recoverActiveWorkoutSession() else {
        coordinator.end(.recovering)
        return
      }
      if workout.workoutConfiguration.activityType == .running {
        guard coordinator.handoffRecovery(to: .run) else {
          coordinator.end(.recovering)
          return
        }
        await run.recover(workout)
      } else if workout.workoutConfiguration.activityType == .traditionalStrengthTraining {
        guard coordinator.handoffRecovery(to: .strength) else {
          coordinator.end(.recovering)
          return
        }
        await strength.recover(workout)
      } else {
        coordinator.end(.recovering)
      }
    }
  }

  func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
    if workoutConfiguration.activityType == .running {
      Task {
        guard let plan = await WatchConnection.shared.takeRunStart() else {
          run.startFailed()
          return
        }
        await run.start(plan)
      }
    } else if workoutConfiguration.activityType == .traditionalStrengthTraining {
      Task {
        await strength.startFromPhoneLaunch()
      }
    }
  }
}

private struct WorkoutView: View {
  @ObservedObject var phone: WatchConnection
  @ObservedObject var run: RunWorkout
  @ObservedObject var strength: StrengthWorkout
  @Environment(\.scenePhase) private var scenePhase
  /// A hold started on this Watch for a timed set.
  @State private var hold: WatchHold?
  /// Asks for the end time when Finish was pressed well after the last set.
  @State private var choosingEnd = false

  private var phoneMessage: String? { run.plan == nil ? phone.message : nil }

  private var runMessage: String? {
    guard run.plan == nil, run.finishedRun == nil, phoneMessage == nil else { return nil }
    // A workout iPhone is recording hides other run messages, but not the one about it.
    guard phone.snapshot?.workout == nil || run.message == RunStartCheck.workoutInProgress.refusal else {
      return nil
    }
    return run.message
  }

  private var strengthMessage: String? {
    guard run.plan == nil, phoneMessage == nil, runMessage == nil else { return nil }
    return strength.message
  }

  var body: some View {
    Group {
      if let plan = run.plan {
        RunWorkoutView(run: run, plan: plan)
      } else if let workout = run.finishedRun, !strength.recording, !strength.awaitingConfirmation {
        // A strength workout started from iPhone comes first, until it is saved or
        // discarded. The effort prompt waits for it.
        RunEffortView(run: run, workout: workout)
      } else {
        home
      }
    }
    .tint(watchAccent)
    .onChange(of: scenePhase, initial: true) { previous, phase in
      if previous != phase, phase == .active {
        phone.invalidateFreshness()
        phone.refresh()
      }
      run.setWatchForeground(phase == .active)
      if phase == .active { Task { await run.resolvePendingEffort() } }
      strength.setWatchForeground(phase == .active)
    }
    // The most recent message shows. A run message clears an earlier command error as it is set,
    // and a later command error replaces an earlier run message.
    .onChange(of: phone.message) { _, message in
      if message != nil { run.dismissMessage() }
    }
    .onChange(of: runMessage) { _, message in
      if let message { AccessibilityNotification.Announcement(message).post() }
    }
  }

  private var home: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        if let message = phoneMessage {
          Text(message).font(.footnote)
        } else if let message = runMessage {
          VStack(alignment: .leading, spacing: 3) {
            Text(message).font(.footnote)
            Button { run.dismissMessage() } label: {
              Text("Dismiss")
                .font(.footnote)
                .foregroundStyle(.tint)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
          }
        } else if let message = strengthMessage {
          VStack(alignment: .leading, spacing: 3) {
            Text(message).font(.footnote)
            Button { strength.dismissMessage() } label: {
              Text("Dismiss")
                .font(.footnote)
                .foregroundStyle(.tint)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
          }
        }
        if run.starting {
          ProgressView("Starting run…")
        } else if let snapshot = phone.snapshot, let workout = snapshot.workout {
          activeWorkout(workout, snapshot: snapshot)
        } else {
          if strength.recording || strength.saving || strength.awaitingConfirmation {
            VStack(alignment: .leading, spacing: 6) {
              healthStatusBar
              if strength.recording {
                healthControlButton
              }
            }
          }
          if let snapshot = phone.snapshot {
            today(snapshot)
          } else {
            Text("Open byo.fitness on iPhone").font(.headline)
          }
        }
        if runMessage == nil, phoneMessage == nil, !phone.reachable, phone.snapshot?.scope != nil {
          Text("iPhone out of reach").font(.footnote).foregroundStyle(.secondary)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 4)
      .padding(.bottom, 8)
    }
  }

  @ViewBuilder
  private func today(_ snapshot: WorkoutSnapshot) -> some View {
    TodayHeader(snapshot: snapshot)
    if let plan = snapshot.plan {
      action("Start workout", .start(plan), from: snapshot)
    }
    if let plan = snapshot.running, plan.isCurrent {
      Button {
        strength.dismissMessage()
        Task { await run.start(plan) }
      } label: {
        Text(startLabel(plan)).foregroundStyle(watchPrimaryInk)
      }
      .buttonStyle(.borderedProminent)
      .disabled(run.waitingToStart)
    }
    if let plan = snapshot.plan {
      ForEach(plan.exercises.indices, id: \.self) { index in
        Text(plan.exercises[index]).font(.footnote).foregroundStyle(.secondary)
      }
    }
    if let food = snapshot.food {
      FoodToday(food: food)
        .id(food.end)
    }
  }

  private func startLabel(_ plan: RunPlan) -> String {
    if run.waitingToStart { return "Waiting for previous workout…" }
    return "Start \(plan.label ?? plan.run.name)"
  }

  private func activeWorkout(_ workout: WorkoutSnapshot.Workout, snapshot: WorkoutSnapshot) -> some View {
    let hasLiveTimer = workout.hold != nil || hold != nil || (workout.restUntil ?? 0) > Date().timeIntervalSince1970 * 1000
    return TimelineView(.periodic(from: .now, by: hasLiveTimer ? 1 : 30)) { context in
      let now = context.date.timeIntervalSince1970 * 1000
      let resting = (workout.restUntil ?? 0) > now
      VStack(alignment: .leading, spacing: 8) {
        if !strength.recording { healthStatusBar }
        if let hold = workout.hold {
          Text(hold.exercise).font(.headline)
          if let phase = hold.phases.first(where: { $0.endsAt > now }) {
            countdown(phase.title, until: phase.endsAt, now: now)
          } else {
            Text("Hold done").font(.headline)
            Text("Open the workout on iPhone to record it.").font(.footnote)
          }
        } else if let end = workout.restUntil, resting {
          countdown("Rest", until: end, now: now)
          if let next = workout.next {
            Text("Next: \(next.name)").font(.headline)
            Text("Set \(next.setIndex + 1) of \(next.count)").font(.footnote)
          }
          action("Skip rest", .workout("skipRest", workout), from: snapshot)
        } else if let next = workout.next {
          if hold == nil, let question = workout.question(at: now) {
            finishQuestion(question, workout: workout, snapshot: snapshot)
          }
          if let end = workout.restUntil, now - end < 600_000 {
            RestDone()
          }
          SetEditor(
            workout: workout, target: next, enabled: phone.reachable && !phone.sending,
            now: context.date, hold: $hold
          ) {
            run.dismissMessage()
            strength.dismissMessage()
            phone.send($0, from: snapshot)
          }
          .id(snapshot.identity)
        } else if let question = workout.question(at: now) {
          finishQuestion(question, workout: workout, snapshot: snapshot)
        } else {
          Text("\(workout.completed)/\(workout.total) sets done").font(.footnote)
          finishButton(workout, earlierEnd: workout.earlierEnd(at: now), snapshot: snapshot)
        }
        WorkoutTitle(snapshot: snapshot)
        if strength.recording { healthStatusBar }
        healthControlButton
      }
      .onChange(of: resting) { wasResting, isResting in
        if wasResting, !isResting, scenePhase == .active,
          let end = workout.restUntil, now - end < 2000 {
          WKInterfaceDevice.current().play(.notification)
        }
      }
    }
  }

  /// Asks about a workout that has sat a while, as the iPhone app does.
  @ViewBuilder
  private func finishQuestion(
    _ question: WorkoutSnapshot.Question, workout: WorkoutSnapshot.Workout, snapshot: WorkoutSnapshot
  ) -> some View {
    let time = timeOfDay(question.end)
    Text(question.title).font(.headline).accessibilityAddTraits(.isHeader)
    Text(question.detail(time: time)).font(.footnote)
    action("Finish at \(time)", .finish(workout, at: question.end), from: snapshot)
    Group {
      if question.left == 0 {
        Button("Finish now") { send(.workout("finish", workout), from: snapshot) }
      }
      Button("Still training") { send(.workout("stillTraining", workout), from: snapshot) }
    }
    .buttonStyle(.bordered)
    .frame(maxWidth: .infinity)
    .disabled(!phone.reachable || phone.sending)
  }

  @ViewBuilder
  private func finishButton(
    _ workout: WorkoutSnapshot.Workout, earlierEnd: Double?, snapshot: WorkoutSnapshot
  ) -> some View {
    if let earlierEnd {
      Button { choosingEnd = true } label: {
        Text("Finish workout").foregroundStyle(watchPrimaryInk)
      }
      .buttonStyle(.borderedProminent)
      .frame(maxWidth: .infinity)
      .disabled(!phone.reachable || phone.sending)
      .confirmationDialog("When did you finish?", isPresented: $choosingEnd) {
        Button("Finish at \(timeOfDay(earlierEnd))") { send(.finish(workout, at: earlierEnd), from: snapshot) }
        Button("Finish now") { send(.workout("finish", workout), from: snapshot) }
      }
    } else {
      action("Finish workout", .workout("finish", workout), from: snapshot)
    }
  }

  private func timeOfDay(_ milliseconds: Double) -> String {
    Date(timeIntervalSince1970: milliseconds / 1000).formatted(date: .omitted, time: .shortened)
  }

  @ViewBuilder
  private var healthStatusBar: some View {
    if strength.recording {
      HStack(spacing: 4) {
        Image(systemName: "heart.fill")
          .foregroundStyle(FitnessPalette.heart)
        if let bpm = strength.heartRate {
          Text("\(bpm) bpm").monospacedDigit()
        } else {
          Text("Apple Health")
        }
        if let kcal = strength.activeCalories, kcal > 0 {
          Text("· \(kcal) kcal").monospacedDigit().foregroundStyle(.secondary)
        }
      }
      .font(.caption2)
      .accessibilityElement(children: .combine)
    } else if strength.awaitingConfirmation {
      VStack(alignment: .leading, spacing: 6) {
        // Only a confirmed snapshot without a scope says the iPhone is signed out.
        Text(phone.snapshotFreshness == .confirmed && phone.snapshot != nil && phone.snapshot?.scope == nil
          ? "Sign in on iPhone to confirm this workout, or choose now."
          : "Waiting for iPhone to confirm workout…")
          .font(.caption2)
          .foregroundStyle(.secondary)
        Button("Save to Apple Health") { strength.resolvePendingNow(save: true) }
          .buttonStyle(.bordered)
          .frame(maxWidth: .infinity)
        Button("Discard recording", role: .destructive) { strength.resolvePendingNow(save: false) }
          .buttonStyle(.bordered)
          .frame(maxWidth: .infinity)
      }
    } else if strength.saving {
      Text("Saving to Apple Health…").font(.caption2).foregroundStyle(.secondary)
    }
  }

  @ViewBuilder
  private var healthControlButton: some View {
    if strength.recording {
      Button("Stop Health recording") { strength.stopManually() }
        .buttonStyle(.plain)
        .font(.caption2)
        .foregroundStyle(.secondary)
        .frame(maxWidth: .infinity, minHeight: 44)
    } else if !strength.starting && !strength.saving && !strength.awaitingConfirmation {
      Button("Record to Apple Health") { strength.startManually() }
        .buttonStyle(.plain)
        .font(.caption2)
        .foregroundStyle(.tint)
        .frame(maxWidth: .infinity, minHeight: 44)
    }
  }

  private func countdown(_ title: String, until: Double, now: Double) -> some View {
    TimerCountdown(title: title, seconds: max(0, Int(ceil((until - now) / 1000))))
  }

  private func action(_ title: String, _ command: WorkoutCommand, from snapshot: WorkoutSnapshot) -> some View {
    Button {
      send(command, from: snapshot)
    } label: {
      Text(title).foregroundStyle(watchPrimaryInk)
    }
      .buttonStyle(.borderedProminent)
      .frame(maxWidth: .infinity)
      .disabled(!phone.reachable || phone.sending)
  }

  private func send(_ command: WorkoutCommand, from snapshot: WorkoutSnapshot) {
    run.dismissMessage()
    strength.dismissMessage()
    phone.send(command, from: snapshot)
  }
}

private struct FoodToday: View {
  let food: WorkoutSnapshot.Food
  @Environment(\.scenePhase) private var scenePhase
  @State private var now = Date.now

  var body: some View {
    let end = Date(timeIntervalSince1970: food.end / 1000)
    Group {
      if now < end {
        VStack(alignment: .leading, spacing: 8) {
          Divider()
          ForEach([food.calories, food.protein] + food.nutrients, id: \.label) { amount in
            foodRow(amount)
          }
        }
      }
    }
    .task(id: scenePhase) {
      now = .now
      let remaining = end.timeIntervalSince(now)
      guard remaining > 0 else { return }
      do {
        try await Task.sleep(for: .seconds(remaining))
        now = .now
      } catch {
        // The view schedules a new check after a scene change.
      }
    }
  }

  private func foodRow(_ amount: WorkoutSnapshot.FoodAmount) -> some View {
    let format = FloatingPointFormatStyle<Double>.number.precision(.fractionLength(0...1))
    let value = amount.value.formatted(format)
    let total = amount.target.map { "\(value) / \($0.formatted(format))" } ?? value
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: 6) {
        Text(amount.label)
        Spacer(minLength: 0)
        Text("\(total) \(amount.unit)").monospacedDigit()
      }
      VStack(alignment: .leading, spacing: 2) {
        Text(amount.label)
        Text("\(total) \(amount.unit)").monospacedDigit()
      }
    }
    .font(.footnote)
    .accessibilityElement(children: .combine)
  }
}

private struct SetEditor: View {
  let workout: WorkoutSnapshot.Workout
  let target: WorkoutSnapshot.SetTarget
  let enabled: Bool
  let now: Date
  @Binding var hold: WatchHold?
  let send: (WorkoutCommand) -> Void
  /// Moves on when a hold phase ends, while the Watch screen is off between clock ticks.
  @State private var phaseEnded = Date.distantPast
  @State private var weight: Double
  @State private var value: Double
  @State private var right: Double
  @State private var confirmSkip = false
  @State private var editing = false

  init(
    workout: WorkoutSnapshot.Workout,
    target: WorkoutSnapshot.SetTarget,
    enabled: Bool,
    now: Date,
    hold: Binding<WatchHold?>,
    send: @escaping (WorkoutCommand) -> Void
  ) {
    self.workout = workout
    self.target = target
    self.enabled = enabled
    self.now = now
    _hold = hold
    self.send = send
    _weight = State(initialValue: target.weight?.value ?? 0)
    _value = State(initialValue: target.value)
    _right = State(initialValue: target.right ?? 0)
  }

  /// The Watch's hold on this set, if one is running.
  private var running: WatchHold? {
    guard let hold, hold.workoutId == workout.workoutId, hold.exerciseIndex == target.exerciseIndex,
      hold.setIndex == target.setIndex
    else { return nil }
    return hold
  }

  private var clock: Date { max(now, phaseEnded) }

  private var phase: WatchHold.Phase? { running?.phase(at: clock) }

  /// Changes whenever the hold moves to another phase.
  private var phaseKey: String {
    guard let phase else { return "none" }
    return "\(phase.title):\(phase.endsAt?.timeIntervalSince1970 ?? 0)"
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Set \(target.setIndex + 1) of \(target.count)").font(.caption.weight(.semibold)).foregroundStyle(.tint)
      Text(target.name).font(.headline).accessibilityAddTraits(.isHeader)
      if let running, let phase, let endsAt = phase.endsAt {
        holdCountdown(running, phase: phase, endsAt: endsAt)
      } else {
        editor
      }
    }
    .onAppear {
      // A hold on a set handled meanwhile, for example on iPhone, ends. One
      // that ran out while this set was off screen records now.
      if hold != nil, running == nil { hold = nil }
      if let running, phase == .done { record(running) }
    }
    .onChange(of: phaseKey) { previous, _ in
      guard let running, let phase, previous != "none" || phase == .done else { return }
      switch phase {
      case .done: record(running)
      case .hold: WKInterfaceDevice.current().play(.start)
      case .ready: WKInterfaceDevice.current().play(.notification)
      }
    }
    .task(id: phaseKey) {
      guard let endsAt = phase?.endsAt else { return }
      do {
        try await Task.sleep(for: .seconds(max(0, endsAt.timeIntervalSinceNow)))
        phaseEnded = .now
      } catch {
        // A new phase or a stopped hold replaces this wait.
      }
    }
  }

  private func holdCountdown(_ running: WatchHold, phase: WatchHold.Phase, endsAt: Date) -> some View {
    let holding = if case .hold = phase { true } else { false }
    return VStack(alignment: .leading, spacing: 8) {
      TimerCountdown(title: phase.title, seconds: max(0, Int(ceil(endsAt.timeIntervalSince(clock)))))
      Button {
        stop(running)
      } label: {
        Label(holding ? "Stop and record" : "Cancel hold", systemImage: "stop.fill")
      }
      .buttonStyle(.bordered)
      .frame(maxWidth: .infinity)
    }
  }

  @ViewBuilder
  private var adjustments: some View {
    let measure = target.timed ? "Seconds" : "Reps"
    let step: ((Double, Bool) -> Double)? = target.timed ? { WatchHold.steppedSeconds($0, up: $1) } : nil
    let increment: Double = target.timed ? 15 : 1
    let minimum: Double = target.timed ? 15 : 0
    if let load = target.weight {
      Adjustment(label: load.label, value: $weight, increment: load.step, minimum: 0, maximum: load.maximum)
    }
    if !target.side {
      Adjustment(label: measure, value: $value, increment: increment, minimum: minimum, maximum: 600, step: step)
    } else {
      Adjustment(
        label: "Left \(measure.lowercased())", value: $value, increment: increment, minimum: minimum, maximum: 600,
        step: step
      )
      Adjustment(
        label: "Right \(measure.lowercased())", value: $right, increment: increment, minimum: minimum,
        maximum: 600, step: step
      )
    }
  }

  @ViewBuilder
  private var editor: some View {
    let ready = value > 0 && (!target.side || right > 0)
    Button {
      editing = true
    } label: {
      SetSummary(target: target, weight: weight, value: value, right: right)
    }
    .buttonStyle(.plain)
    .accessibilityHint("Edit this set with the minus and plus buttons.")
    .sheet(isPresented: $editing) {
      ScrollView {
        VStack(spacing: 10) {
          Text(target.name).font(.headline)
          adjustments
          Button("Back to set") { editing = false }
            .buttonStyle(.bordered)
        }
      }
    }
    if target.timed {
      Button {
        start()
      } label: {
        Text("Start hold").foregroundStyle(watchPrimaryInk)
      }
      .buttonStyle(.borderedProminent)
      .frame(maxWidth: .infinity)
      .disabled(!ready)
      .accessibilityHint("Counts down 5 seconds to get into position, then the hold.")
      // Records the set as entered, without the timer.
      Button("Done") { done(value: value, right: right) }
        .buttonStyle(.bordered)
        .frame(maxWidth: .infinity)
        .disabled(!enabled || !ready)
    } else {
      Button {
        done(value: value, right: right)
      } label: {
        Text("Done").foregroundStyle(watchPrimaryInk)
      }
      .buttonStyle(.borderedProminent)
      .frame(maxWidth: .infinity)
      .disabled(!enabled || !ready)
    }
    Button("Skip set") { confirmSkip = true }
      .buttonStyle(.plain)
      .foregroundStyle(.secondary)
      .frame(maxWidth: .infinity, minHeight: 44)
      .disabled(!enabled)
      .confirmationDialog("Skip this set?", isPresented: $confirmSkip) {
        Button("Skip set", role: .destructive) { send(.set("skip", workout, target)) }
      }
  }

  private func start() {
    phaseEnded = .distantPast
    hold = WatchHold(
      workoutId: workout.workoutId, exerciseIndex: target.exerciseIndex, setIndex: target.setIndex,
      startedAt: .now, seconds: value, right: target.side ? right : nil
    )
    WKInterfaceDevice.current().play(.click)
  }

  /// Ends the hold now. Seconds held on each side reached fill the set, which
  /// Done then records.
  private func stop(_ running: WatchHold) {
    let held = running.held(at: .now)
    if let seconds = held.value { value = seconds }
    if let seconds = held.right { right = seconds }
    hold = nil
    WKInterfaceDevice.current().play(.click)
  }

  /// A finished hold records every target and marks the set done. The Watch
  /// cues the end itself; the save's confirmation follows from iPhone.
  private func record(_ running: WatchHold) {
    WKInterfaceDevice.current().play(.stop)
    hold = nil
    value = running.seconds
    if let seconds = running.right { right = seconds }
    done(value: running.seconds, right: running.right ?? right)
  }

  private func done(value: Double, right: Double) {
    var command = WorkoutCommand.set("done", workout, target)
    command.units = workout.units
    command.weight = target.weight == nil ? nil : weight
    command.value = value
    command.right = !target.side ? nil : right
    send(command)
  }
}
