import XCTest
@testable import FitnessHealthCore

final class FlyoverRecordingTests: XCTestCase {
  func testAFinishedRecordingHandsBackTheVideo() {
    var recording = FlyoverRecording()
    XCTAssertTrue(recording.capturing)
    XCTAssertEqual(recording.handle(.lastFrame), .init(writer: .finish))
    XCTAssertFalse(recording.capturing)
    XCTAssertEqual(recording.handle(.written(completed: true)), .init(settle: .video))
    XCTAssertEqual(recording.phase, .ended)
  }

  func testStopWhileCapturingStopsTheWriterAndDeletesTheFile() {
    var recording = FlyoverRecording()
    XCTAssertEqual(recording.handle(.cancel), .init(writer: .cancel, deleteFile: true, settle: .cancelled))
    XCTAssertFalse(recording.capturing)
    // A second Stop, or Close after Stop, does nothing more.
    XCTAssertEqual(recording.handle(.cancel), .init())
  }

  func testCloseWhileFinishingSettlesAtOnceAndDeletesTheFileWhenWritten() {
    var recording = FlyoverRecording()
    _ = recording.handle(.lastFrame)
    XCTAssertEqual(recording.handle(.cancel), .init(settle: .cancelled))
    XCTAssertEqual(recording.handle(.cancel), .init())
    XCTAssertEqual(recording.handle(.written(completed: true)), .init(deleteFile: true))
    XCTAssertEqual(recording.phase, .ended)
  }

  func testAFailedWriterEndsTheRecording() {
    var recording = FlyoverRecording()
    XCTAssertEqual(recording.handle(.writerFailed), .init(writer: .cancel, deleteFile: true, settle: .failed))
    XCTAssertEqual(recording.handle(.lastFrame), .init())
    XCTAssertEqual(recording.handle(.cancel), .init())
  }

  func testAFileThatFailsToFinishIsDeleted() {
    var recording = FlyoverRecording()
    _ = recording.handle(.lastFrame)
    XCTAssertEqual(recording.handle(.written(completed: false)), .init(deleteFile: true, settle: .failed))
  }
}
