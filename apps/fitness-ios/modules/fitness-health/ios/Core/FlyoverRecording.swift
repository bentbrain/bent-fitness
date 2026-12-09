import Foundation

/// One flyover recording, from Record until its call is settled and its file is either handed back
/// or deleted. The flyover feeds it what happens, and each step says what to do with the writer,
/// the file and the call, so Stop, Close and a failing writer end every recording the same way,
/// at any point.
public struct FlyoverRecording: Equatable {
  public enum Phase: Equatable {
    /// Frames are going to the writer.
    case capturing
    /// The last frame is written and the writer is finishing the file.
    case finishing
    /// Stop or Close came while the writer was finishing. The call is already settled, and the
    /// file is deleted once the writer is done with it.
    case finishingCancelled
    /// The call is settled and the file is handed back or deleted.
    case ended
  }

  public enum Event: Equatable {
    /// Stop, Close, or a new recording replacing this one.
    case cancel
    /// The writer reports `failed`, for example when storage fills.
    case writerFailed
    /// The last frame went to the writer.
    case lastFrame
    /// The writer finished the file, `completed` or not.
    case written(completed: Bool)
  }

  public enum Outcome: Equatable {
    case video
    case cancelled
    case failed
  }

  public enum WriterAction: Equatable {
    /// Stop writing at once.
    case cancel
    /// Finish the file, then report `written`.
    case finish
  }

  /// What to do after an event. Anything left nil stays as it is.
  public struct Step: Equatable {
    public var writer: WriterAction?
    public var deleteFile = false
    /// Settle the call with this outcome.
    public var settle: Outcome?

    public init(writer: WriterAction? = nil, deleteFile: Bool = false, settle: Outcome? = nil) {
      self.writer = writer
      self.deleteFile = deleteFile
      self.settle = settle
    }
  }

  public private(set) var phase: Phase = .capturing

  public init() {}

  /// Whether frames should still go to the writer.
  public var capturing: Bool { phase == .capturing }

  public mutating func handle(_ event: Event) -> Step {
    switch (phase, event) {
    case (.capturing, .cancel):
      phase = .ended
      return Step(writer: .cancel, deleteFile: true, settle: .cancelled)
    case (.capturing, .writerFailed):
      phase = .ended
      return Step(writer: .cancel, deleteFile: true, settle: .failed)
    case (.capturing, .lastFrame):
      phase = .finishing
      return Step(writer: .finish)
    case (.finishing, .cancel):
      phase = .finishingCancelled
      return Step(settle: .cancelled)
    case (.finishing, .written(let completed)):
      phase = .ended
      return completed ? Step(settle: .video) : Step(deleteFile: true, settle: .failed)
    case (.finishingCancelled, .written):
      phase = .ended
      return Step(deleteFile: true)
    default:
      return Step()
    }
  }
}
