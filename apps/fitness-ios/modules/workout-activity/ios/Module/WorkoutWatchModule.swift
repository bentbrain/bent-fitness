import ExpoModulesCore
import Foundation
import HealthKit
import OSLog
import UIKit
import WatchConnectivity

public final class WorkoutWatchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WorkoutWatch")
    Events("onCommand")

    OnStartObserving { [weak self] in
      WorkoutWatchBridge.shared.listen { [weak self] token, request in
        self?.sendEvent("onCommand", ["token": token, "request": request])
      }
    }
    OnStopObserving {
      WorkoutWatchBridge.shared.listen(nil)
    }
    AsyncFunction("startRun") { (day: String, sessionId: String?) async -> Bool in
      await WorkoutWatchBridge.shared.startRun(day: day, sessionId: sessionId)
    }
    AsyncFunction("startStrength") { (workoutId: String) async -> Bool in
      await WorkoutWatchBridge.shared.startStrength(workoutId: workoutId)
    }
    Function("setRunVoiceScope") { (scope: String?) in
      WorkoutWatchBridge.shared.setRunVoiceScope(scope)
    }
    Function("publish") { (snapshot: String) in
      WorkoutWatchBridge.shared.publish(snapshot)
    }
    Function("isPending") { (token: String) in
      WorkoutWatchBridge.shared.isPending(token)
    }
    Function("reply") { (token: String, message: String?, fresh: Bool?) in
      WorkoutWatchBridge.shared.reply(token, message: message, fresh: fresh ?? false)
    }
  }
}

/// Delivers wrist actions to the signed-in iPhone app and sends back its latest workout.
/// All mutable bridge state is accessed on queue.
final class WorkoutWatchBridge: NSObject, @unchecked Sendable {
  static let shared = WorkoutWatchBridge()

  private let queue = DispatchQueue(label: "build.bent.fitness.watch")
  private var listener: ((String, String?) -> Void)?
  private struct PendingReply {
    let reply: ([String: Any]) -> Void
    let checkedWorkoutId: String?
    let watchToken: String?
  }
  private struct ExpiredRefresh {
    let checkedWorkoutId: String?
    let watchToken: String?
    let expiresAt: Date
  }
  private struct ColdRefresh {
    let checkedWorkoutId: String?
    let watchToken: String?
    let expiresAt: Date
  }
  private var pending: [String: PendingReply] = [:]
  private var expiredRefreshes: [String: ExpiredRefresh] = [:]
  private var pendingColdRefresh: ColdRefresh?
  private var packet: [String: Any] = [:]
  private var snapshot = ""
  private var publishedVoiceScope: String?
  private var hasPublishedSnapshot = false
  private var version = 0.0
  private var contextDeliveredSequence = 0.0
  private var lastPushedSequence = 0.0
  @MainActor private var refreshBackgroundTask = UIBackgroundTaskIdentifier.invalid
  private let log = Logger(subsystem: "build.bent.fitness", category: "watchBridge")
  private let health = HKHealthStore()
  /// A `CueMirror`, from iOS 17.
  private var cueMirror: AnyObject?
  /// When the Watch sent the latest cancel, which can arrive over two routes.
  private var cancelledAt = 0.0
  /// When the Watch sent the newest cue this iPhone accepted.
  private var offeredAt = 0.0
  private static let voiceKey = "watchRunVoiceScope"
  private var voiceScope = UserDefaults.standard.string(forKey: voiceKey)
  private struct PublishedRun {
    let scope: String
    let day: String
    let data: Data
    /// The run's day, name, steps and halfway distance, which decide what it records. Its label,
    /// cue setting, session id format and repeat grouping can change without changing the run,
    /// as in `sameRunPlan` and the Watch's `samePlan`.
    let plan: Data
  }
  private struct RunStart {
    let id: UUID
    let scope: String
    let sessionId: String?
    /// The run's `plan` when iPhone checked it.
    let data: Data
    let answer: (Bool) -> Void
  }
  private struct StrengthStart {
    let workoutId: String
    let scope: String
    let expiresAt: Date
  }
  private var runStart: RunStart?
  private var strengthStart: StrengthStart?
  private let unavailable = "Open byo.fitness on iPhone and try again."
  /// The largest snapshot, in bytes, that still carries every run of the day. Watch Connectivity
  /// takes about 64 KB, and a run start's reply adds the chosen run to the snapshot.
  private static let runOptionsLimit = 32_000

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
    RunVoice.prepareCategory()
    if #available(iOS 17.0, *), cueMirror == nil {
      cueMirror = CueMirror(health: health, ended: RunVoice.shared.finishHold) { [weak self] message, reply in
        self?.queue.async {
          guard let self, !self.answerRunCue(message, route: "mirrored run", reply: reply) else { return }
          reply([:])
        }
      }
    }
  }

  func listen(_ listener: ((String, String?) -> Void)?) {
    queue.async {
      self.listener = listener
      guard let listener, let cold = self.pendingColdRefresh else { return }
      self.pendingColdRefresh = nil
      guard cold.expiresAt > Date() else {
        self.updateRefreshBackgroundTask()
        return
      }
      let token = UUID().uuidString
      self.expiredRefreshes[token] = ExpiredRefresh(
        checkedWorkoutId: cold.checkedWorkoutId,
        watchToken: cold.watchToken,
        expiresAt: Date().addingTimeInterval(60)
      )
      self.scheduleRefreshExpiry(after: 60)
      self.updateRefreshBackgroundTask()
      listener(token, nil)
    }
  }

  func setRunVoiceScope(_ scope: String?) {
    queue.async {
      guard self.voiceScope != scope else { return }
      self.voiceScope = scope
      UserDefaults.standard.set(scope, forKey: Self.voiceKey)
      RunVoice.shared.cancel()
    }
  }

  func publish(_ json: String) {
    queue.async {
      if self.snapshot == json {
        if !self.packet.isEmpty && (self.contextDeliveredSequence < self.version || self.lastPushedSequence < self.version) {
          self.sendContext(pushLive: true)
        }
        return
      }
      self.snapshot = json
      self.hasPublishedSnapshot = true
      self.version = max(Date().timeIntervalSince1970 * 1000, self.version + 1)
      var outgoing = json
      if var fields = self.snapshotFields(json) {
        self.publishedVoiceScope = fields["voiceScope"] as? String
        let strippedHistory = fields.removeValue(forKey: "allFinishedWorkoutIds") != nil
        let strippedTimes = fields.removeValue(forKey: "allFinishedWorkoutTimes") != nil
        if strippedHistory || strippedTimes,
          let data = try? JSONSerialization.data(withJSONObject: fields),
          let message = String(data: data, encoding: .utf8) {
          outgoing = message
        }
        // The Watch gets every run of the day in `runningOptions`, so it can check a later run's
        // steps before recording it. A day whose runs would make the snapshot too large for Watch
        // Connectivity sends the first run and every run's session id instead.
        if outgoing.utf8.count > Self.runOptionsLimit, fields.removeValue(forKey: "runningOptions") != nil,
          let data = try? JSONSerialization.data(withJSONObject: fields),
          let message = String(data: data, encoding: .utf8) {
          outgoing = message
        }
      } else {
        self.publishedVoiceScope = nil
      }
      self.packet = ["snapshot": outgoing, "sequence": self.version]
      self.sendContext(pushLive: true)
    }
  }

  private func snapshotFields(_ json: String) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any]
  }

  private func currentRun(sessionId: String?) -> PublishedRun? {
    guard let fields = snapshotFields(snapshot),
      let scope = fields["scope"] as? String
    else { return nil }
    let options = fields["runningOptions"] as? [[String: Any]] ?? [fields["running"] as? [String: Any]].compactMap { $0 }
    // A run without an id is the day's regular session, which has an id from records contract 7.
    let regular = "00000000-0000-4000-8000-000000000070"
    let wanted = (sessionId ?? regular).lowercased()
    guard let run = options.first(where: { (($0["planSessionId"] as? String) ?? regular).lowercased() == wanted }),
      let day = run["day"] as? String,
      let expiresAt = run["expiresAt"] as? Double, expiresAt > Date().timeIntervalSince1970 * 1000,
      let data = try? JSONSerialization.data(withJSONObject: run, options: .sortedKeys)
    else { return nil }
    // `distanceGoalMetres` beside the run is its halfway distance, whether the plan writes it out
    // or sums the steps.
    let structured = run["run"] as? [String: Any] ?? [:]
    let steps = (structured["steps"] as? [[String: Any]] ?? []).map { step in
      ["name", "metric", "target", "pace"].reduce(into: [String: Any]()) { $0[$1] = step[$1] ?? NSNull() }
    }
    let planFields: [String: Any] = [
      "day": day, "name": structured["name"] ?? NSNull(), "steps": steps,
      "distanceGoalMetres": run["distanceGoalMetres"] ?? NSNull(),
    ]
    guard let plan = try? JSONSerialization.data(withJSONObject: planFields, options: .sortedKeys) else { return nil }
    return PublishedRun(scope: scope, day: day, data: data, plan: plan)
  }

  func startRun(day: String, sessionId: String?) async -> Bool {
    await withCheckedContinuation { continuation in
      queue.async {
        guard WCSession.isSupported(), WCSession.default.isWatchAppInstalled,
          self.runStart == nil, let run = self.currentRun(sessionId: sessionId), run.day == day
        else {
          continuation.resume(returning: false)
          return
        }
        let id = UUID()
        self.runStart = RunStart(id: id, scope: run.scope, sessionId: sessionId, data: run.plan, answer: {
          continuation.resume(returning: $0)
        })
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .running
        configuration.locationType = .outdoor
        self.health.startWatchApp(with: configuration) { launched, _ in
          if !launched { self.queue.async { self.failRunStart(id) } }
        }
        self.queue.asyncAfter(deadline: .now() + 20) { self.failRunStart(id) }
      }
    }
  }

  private func currentStrength(workoutId: String?) -> (workoutId: String, scope: String)? {
    guard let fields = snapshotFields(snapshot),
      let scope = fields["scope"] as? String,
      let workout = fields["workout"] as? [String: Any],
      let id = workout["workoutId"] as? String,
      workoutId == nil || workoutId == id
    else { return nil }
    return (id, scope)
  }

  func startStrength(workoutId: String) async -> Bool {
    await withCheckedContinuation { continuation in
      queue.async {
        guard WCSession.isSupported(), WCSession.default.isWatchAppInstalled,
          let active = self.currentStrength(workoutId: workoutId)
        else {
          continuation.resume(returning: false)
          return
        }
        self.strengthStart = StrengthStart(
          workoutId: active.workoutId, scope: active.scope, expiresAt: Date().addingTimeInterval(30)
        )
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .traditionalStrengthTraining
        configuration.locationType = .indoor
        self.health.startWatchApp(with: configuration) { launched, _ in
          continuation.resume(returning: launched)
        }
      }
    }
  }

  private func strengthStartReply() -> [String: Any] {
    var reply = packet
    guard let pending = strengthStart else { return reply }
    strengthStart = nil
    guard pending.expiresAt > Date(),
      let active = currentStrength(workoutId: pending.workoutId),
      active.scope == pending.scope
    else { return reply }
    reply["workoutId"] = active.workoutId
    reply["scope"] = active.scope
    return reply
  }

  private func refreshFallbackReply() -> [String: Any] {
    var response = packet.isEmpty && WCSession.isSupported() ? WCSession.default.applicationContext : packet
    response["fresh"] = !snapshot.isEmpty && snapshotFields(snapshot)?["scope"] == nil
    return response
  }

  private func scheduleRefreshExpiry(after seconds: TimeInterval) {
    queue.asyncAfter(deadline: .now() + seconds) { [weak self] in
      guard let self else { return }
      let now = Date()
      self.expiredRefreshes = self.expiredRefreshes.filter { $0.value.expiresAt > now }
      if let cold = self.pendingColdRefresh, cold.expiresAt <= now {
        self.pendingColdRefresh = nil
      }
      self.updateRefreshBackgroundTask()
    }
  }

  private func updateRefreshBackgroundTask() {
    let needsTask = !pending.isEmpty || !expiredRefreshes.isEmpty || pendingColdRefresh != nil
    DispatchQueue.main.async {
      MainActor.assumeIsolated {
        if needsTask {
          if self.refreshBackgroundTask == .invalid {
            self.refreshBackgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Watch sync") { [weak self] in
              MainActor.assumeIsolated { self?.endRefreshBackgroundTask() }
            }
          }
        } else {
          self.endRefreshBackgroundTask()
        }
      }
    }
  }

  @MainActor
  private func endRefreshBackgroundTask() {
    guard refreshBackgroundTask != .invalid else { return }
    let taskId = refreshBackgroundTask
    refreshBackgroundTask = .invalid
    UIApplication.shared.endBackgroundTask(taskId)
  }

  private func failRunStart(_ id: UUID) {
    guard let pending = runStart, pending.id == id else { return }
    runStart = nil
    pending.answer(false)
  }

  func isPending(_ token: String) -> Bool {
    queue.sync { pending[token] != nil }
  }

  func reply(_ token: String, message: String?, fresh: Bool = false) {
    queue.async { self.complete(token, message: message, fresh: fresh) }
  }

  // Workout IDs compare without case: an older Watch build can ask about an
  // upper-case ID that Fitness stores in lower case.
  private func checkedWorkoutDisposition(_ workoutId: String) -> (finished: Bool, finishedAtMs: Double?)? {
    guard let fields = snapshotFields(snapshot) else { return nil }
    let key = workoutId.lowercased()
    let matches = { (id: String) in id.lowercased() == key }
    if let pendingIds = fields["pendingWorkoutIds"] as? [String], pendingIds.contains(where: matches) {
      return nil
    }
    let finished: Bool
    if let all = fields["allFinishedWorkoutIds"] as? [String] {
      finished = all.contains(where: matches)
    } else if let recent = fields["finishedWorkoutIds"] as? [String] {
      finished = recent.contains(where: matches)
    } else {
      return nil
    }
    guard finished else { return (false, nil) }
    let allTimes = fields["allFinishedWorkoutTimes"] as? [String: Any]
    let recentTimes = fields["finishedWorkoutTimes"] as? [String: Any]
    let time = (allTimes?.first { matches($0.key) } ?? recentTimes?.first { matches($0.key) })?.value
    let finishedAtMs = (time as? NSNumber)?.doubleValue
    return (true, finishedAtMs)
  }

  private func confirmedPayload(checkedWorkoutId: String?, watchToken: String?) -> [String: Any] {
    var response = packet
    response["fresh"] = true
    if let watchToken { response["watchToken"] = watchToken }
    if let workoutId = checkedWorkoutId, let disposition = checkedWorkoutDisposition(workoutId) {
      response["checkedWorkoutId"] = workoutId
      response["checkedWorkoutFinished"] = disposition.finished
      if let finishedAtMs = disposition.finishedAtMs, finishedAtMs.isFinite {
        response["checkedWorkoutFinishedAt"] = finishedAtMs
      }
    }
    return response
  }

  private func complete(_ token: String, message: String?, fresh: Bool = false, timedOut: Bool = false) {
    let now = Date()
    expiredRefreshes = expiredRefreshes.filter { $0.value.expiresAt > now }
    if let entry = pending.removeValue(forKey: token) {
      var response = fresh
        ? confirmedPayload(checkedWorkoutId: entry.checkedWorkoutId, watchToken: entry.watchToken)
        : packet
      if !fresh {
        response["fresh"] = false
        if timedOut {
          response["timedOut"] = true
          if expiredRefreshes.count >= 16 { expiredRefreshes.removeAll() }
          expiredRefreshes[token] = ExpiredRefresh(
            checkedWorkoutId: entry.checkedWorkoutId,
            watchToken: entry.watchToken,
            expiresAt: now.addingTimeInterval(60)
          )
          scheduleRefreshExpiry(after: 60)
        }
      }
      if let message { response["error"] = message }
      entry.reply(response)
      updateRefreshBackgroundTask()
      return
    }
    guard fresh, message == nil, let expired = expiredRefreshes.removeValue(forKey: token),
      WCSession.isSupported()
    else {
      updateRefreshBackgroundTask()
      return
    }
    updateRefreshBackgroundTask()
    let session = WCSession.default
    guard session.activationState == .activated, session.isReachable else { return }
    let response = confirmedPayload(checkedWorkoutId: expired.checkedWorkoutId, watchToken: expired.watchToken)
    lastPushedSequence = version
    session.sendMessage(response, replyHandler: nil, errorHandler: nil)
  }

  private func sendContext(pushLive: Bool = false) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isWatchAppInstalled, !packet.isEmpty else { return }
    if contextDeliveredSequence < version {
      do {
        try session.updateApplicationContext(packet)
        contextDeliveredSequence = version
      } catch {
        log.error("Couldn't update Watch application context: \(error.localizedDescription, privacy: .public)")
      }
    }
    if pushLive, session.isReachable, lastPushedSequence < version {
      let currentVersion = version
      lastPushedSequence = currentVersion
      session.sendMessage(packet, replyHandler: nil) { [weak self] error in
        self?.queue.async {
          guard let self, self.lastPushedSequence == currentVersion else { return }
          self.lastPushedSequence = 0
          self.log.notice("Live Watch push failed: \(error.localizedDescription, privacy: .public)")
        }
      }
    }
  }
}

extension WorkoutWatchBridge: WCSessionDelegate {
  func session(
    _ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?
  ) {
    queue.async { self.sendContext(pushLive: session.isReachable) }
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    queue.async { self.sendContext(pushLive: session.isReachable) }
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    guard session.isReachable else { return }
    queue.async { self.sendContext(pushLive: true) }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {
    RunVoice.shared.cancel()
  }

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  /// Answers a Watch run cue message, and returns false for any other message:
  /// - `runCueWake`: keeps this iPhone running for the next cue of a run.
  /// - `runCueOffer`: replies `accept` at once, without speaking.
  /// - `runCueGrant`: speaks an accepted cue and replies `spoken`.
  /// - `runCueStatus`: replies `spoken` for a cue whose hand-over answer was lost,
  ///   or nothing when this iPhone can't account for the cue.
  /// - `runCue`: an empty cue stops speech. A cue from an earlier Watch release,
  ///   which leaves every cue to iPhone, plays here.
  /// Messages arrive through Watch Connectivity, the mirrored run or both, so
  /// answering one twice must change nothing.
  /// Cues belong to the run the runner opened on this iPhone, so their scope must
  /// match the published snapshot.
  private func answerRunCue(
    _ message: [String: Any], route: String, reply: @escaping ([String: Any]) -> Void
  ) -> Bool {
    let offer = message["runCueOffer"] as? String
    let cue = message["runCue"] as? String
    let grant = message["runCueGrant"] as? String
    let status = message["runCueStatus"] as? String
    let wake = message["runCueWake"] as? Bool == true
    guard offer != nil || cue != nil || grant != nil || status != nil || wake else { return false }
    // A locked iPhone can wake in a fresh process. Use the cached voiceScope from
    // `publish(_:)`, or the persisted UserDefaults voiceScope (verified against
    // `applicationContext` if already hydrated) before JS mounts.
    let scoped: Bool = voiceScope.map { scope in
      guard message["scope"] as? String == scope else { return false }
      if hasPublishedSnapshot {
        return publishedVoiceScope == scope
      }
      if let contextJson = WCSession.default.applicationContext["snapshot"] as? String, !contextJson.isEmpty {
        let contextVoiceScope = snapshotFields(contextJson)?["voiceScope"] as? String
        publishedVoiceScope = contextVoiceScope
        hasPublishedSnapshot = true
        return contextVoiceScope == scope
      }
      return true
    } ?? false
    if wake {
      reply(["headphones": scoped && RunVoice.headphonesConnected()])
      if scoped { readyForCues() }
      return true
    }
    if let status {
      guard scoped, Self.validCueId(status) else {
        reply([:])
        return true
      }
      RunVoice.shared.status(id: status) { spoken in reply(spoken.map { ["spoken": $0] } ?? [:]) }
      return true
    }
    if let grant {
      guard scoped, Self.validCueId(grant) else {
        reply(["spoken": false])
        return true
      }
      RunVoice.shared.handOver(id: grant) { spoken in reply(["spoken": spoken]) }
      return true
    }
    let now = Date().timeIntervalSince1970
    let at = message["at"] as? Double ?? 0
    if let cue {
      // An earlier Watch release ignores this reply.
      reply([:])
      guard scoped, at >= now - 8, at <= now + 2, cue.utf8.count <= 512 else { return true }
      if cue.isEmpty {
        cancelCues(sentAt: at)
      } else {
        RunVoice.shared.speakForEarlierWatch(text: cue, at: at, halfway: message["halfway"] as? Bool == true)
      }
      return true
    }
    // An offer sent before the latest cancel can arrive after it, by the other route.
    guard let offer, scoped, at > cancelledAt, at >= now - RunVoice.offerMaxAge, at <= now + 2,
      !offer.isEmpty, offer.utf8.count <= 512,
      let id = message["id"] as? String, Self.validCueId(id)
    else {
      log.notice("Declined a cue from the \(route, privacy: .public): scope \(scoped), \(now - at, privacy: .public)s old")
      reply(["accept": false])
      return true
    }
    let announcement = message["announcement"] as? Bool == true
    let anyOutput = message["anyOutput"] as? Bool == true
    // Cue registration and playback run on RunVoice's own high-priority serial queue,
    // never waiting on the main thread while React Native launches in the background.
    // The offer is enqueued strictly before any subsequent hand-over.
    let accept = anyOutput || RunVoice.headphonesConnected()
    let ports = RunVoice.currentOutputPortsDescription()
    log.notice(
      "Cue from the \(route, privacy: .public): accepted \(accept), \(now - at, privacy: .public)s old, output \(ports, privacy: .public)")
    if accept {
      offeredAt = max(offeredAt, at)
      RunVoice.shared.offerAccepted(id: id, text: offer, at: at, announcement: announcement, anyOutput: anyOutput)
    }
    // The Watch keeps the cue unless this iPhone accepts it and the Watch then hands it over.
    reply(["accept": accept])
    return true
  }

  private func readyForCues() {
    RunVoice.shared.stayReady()
    // Only a mirrored run, from iOS 17, brings cues while the wrist is down.
    if #available(iOS 17.0, *) { RunVoice.shared.hold(for: RunVoice.runHoldSeconds) }
  }

  /// Stops every cue, unless this cancel already arrived by the other route or
  /// a newer cue got here before it.
  private func cancelCues(sentAt at: Double) {
    guard at > cancelledAt else { return }
    cancelledAt = at
    if at > offeredAt { RunVoice.shared.cancel() }
  }

  private static func validCueId(_ id: String) -> Bool {
    !id.isEmpty && id.utf8.count <= 64
  }

  func session(
    _ session: WCSession, didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    queue.async {
      if self.answerRunCue(message, route: "message", reply: replyHandler) { return }
      if message["takeStrengthStart"] as? Bool == true {
        replyHandler(self.strengthStartReply())
        return
      }
      if message["takeRunStart"] as? Bool == true {
        guard let pending = self.runStart else {
          replyHandler([:])
          return
        }
        guard let run = self.currentRun(sessionId: pending.sessionId),
          run.scope == pending.scope, run.plan == pending.data else {
          self.failRunStart(pending.id)
          replyHandler([:])
          return
        }
        self.runStart = nil
        // The plan the run came from, so the Watch checks it against the same plan.
        var reply = self.packet
        reply["run"] = run.data
        replyHandler(reply)
        pending.answer(true)
        return
      }
      let refresh = message["refresh"] as? Bool == true
      let request = message["request"] as? String
      let validCommand = request.map { !$0.isEmpty && $0.utf8.count <= 2048 } ?? false
      let checkedWorkoutId = refresh
        ? (message["workoutId"] as? String).flatMap { !$0.isEmpty && $0.utf8.count <= 128 ? $0 : nil }
        : nil
      let watchToken = refresh
        ? (message["watchToken"] as? String).flatMap { !$0.isEmpty && $0.utf8.count <= 128 ? $0 : nil }
        : nil
      guard refresh || validCommand, self.pending.count < 8 else {
        replyHandler(refresh ? self.refreshFallbackReply() : ["error": self.unavailable])
        return
      }
      guard let listener = self.listener else {
        if refresh {
          // Cold background launch: remember the refresh so JS runs it as soon as it mounts
          // and pushes the fresh snapshot back via sendMessage.
          self.pendingColdRefresh = ColdRefresh(
            checkedWorkoutId: checkedWorkoutId,
            watchToken: watchToken,
            expiresAt: Date().addingTimeInterval(15)
          )
          self.scheduleRefreshExpiry(after: 15)
          self.updateRefreshBackgroundTask()
          var fallback = self.refreshFallbackReply()
          fallback["timedOut"] = true
          replyHandler(fallback)
        } else {
          replyHandler(["error": self.unavailable])
        }
        return
      }
      let token = UUID().uuidString
      self.pending[token] = PendingReply(
        reply: replyHandler, checkedWorkoutId: checkedWorkoutId, watchToken: watchToken
      )
      self.updateRefreshBackgroundTask()
      listener(token, refresh ? nil : request)
      self.queue.asyncAfter(deadline: .now() + (refresh ? 3.5 : 4)) {
        self.complete(token, message: refresh ? nil : self.unavailable, timedOut: refresh)
      }
    }
  }
}
