import Foundation

/// A run cue message, or the answer to one, as it travels between Apple Watch and
/// iPhone through the mirrored workout session, which carries plain data and has no
/// answers of its own.
struct CueFrame {
  let id: String
  let isAnswer: Bool
  let fields: [String: Any]

  init(id: String, isAnswer: Bool, fields: [String: Any]) {
    self.id = id
    self.isAnswer = isAnswer
    self.fields = fields
  }

  /// Reads a frame, or returns nil for data that isn't one.
  init?(_ data: Data) {
    guard let list = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
      let id = list["id"] as? String, let isAnswer = list["answer"] as? Bool,
      let fields = list["fields"] as? [String: Any]
    else { return nil }
    self.init(id: id, isAnswer: isAnswer, fields: fields)
  }

  var data: Data? {
    try? PropertyListSerialization.data(
      fromPropertyList: ["id": id, "answer": isAnswer, "fields": fields], format: .binary, options: 0)
  }
}
