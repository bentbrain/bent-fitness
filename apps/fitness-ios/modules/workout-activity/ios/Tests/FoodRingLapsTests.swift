import XCTest

@testable import FitnessRunProgress

/// The widget's Food rings against packages/fitness-contracts food-rings,
/// whose `ringLaps` gave these values for the dark ring colours on the ink card.
final class FoodRingLapsTests: XCTestCase {
  private let ink = RingRGB(hex: 0x141612)

  func testHalfALapFadesFromAPaleStartToAFullTip() {
    let laps = FoodRingLaps.laps(ratio: 0.5, colour: RingRGB(hex: 0x38BDF8), fade: ink, dark: true)
    XCTAssertEqual(laps.start?.angle, 0)
    XCTAssertEqual(laps.start?.colour.hex, "#1e4350")
    XCTAssertEqual(laps.arcs.count, 120)
    XCTAssertEqual(laps.arcs[0].from, 0)
    XCTAssertEqual(laps.arcs[0].to, 2.1, accuracy: 1e-9)
    XCTAssertEqual(laps.arcs[0].colour.hex, "#1e4350")
    XCTAssertEqual(laps.arcs[100].colour.hex, "#2e8eb8")
    XCTAssertEqual(laps.arcs.last?.colour.hex, "#38bcf6")
    XCTAssertEqual(laps.arcs.last?.to, 180)
    XCTAssertEqual(laps.ends.map(\.angle), [180])
    XCTAssertEqual(laps.ends.map(\.colour.hex), ["#38bdf8"])
    XCTAssertFalse(laps.beyond)
  }

  func testLapsPastTheTargetBlendWhereTheyOverlap() {
    let laps = FoodRingLaps.laps(ratio: 1.4, colour: RingRGB(hex: 0xFB7185), fade: ink, dark: true)
    XCTAssertNil(laps.start)
    XCTAssertEqual(laps.arcs.count, 240)
    XCTAssertEqual(laps.arcs[0].colour.hex, "#8a5559")
    XCTAssertEqual(laps.arcs[100].colour.hex, "#623539")
    XCTAssertEqual(laps.arcs.last?.colour.hex, "#fa7185")
    XCTAssertEqual(laps.ends.count, 1)
    XCTAssertEqual(laps.ends[0].angle, 144, accuracy: 1e-9)
    XCTAssertEqual(laps.ends[0].colour.hex, "#fc8ea0")
  }

  func testOneLapHasNoEndsAndNothingDrawsNothing() {
    let green = RingRGB(hex: 0x30D183)
    let full = FoodRingLaps.laps(ratio: 1, colour: green, fade: ink, dark: true)
    XCTAssertNil(full.start)
    XCTAssertEqual(full.arcs.count, 240)
    XCTAssertEqual(full.arcs[10].colour.hex, "#1c4931")
    XCTAssertEqual(full.arcs.last?.colour.hex, "#30d083")
    XCTAssertEqual(full.ends, [])
    XCTAssertEqual(FoodRingLaps.laps(ratio: 0, colour: green, fade: ink, dark: true).arcs, [])
  }

  func testTheRingsStopAtFourLaps() {
    let laps = FoodRingLaps.laps(ratio: 5, colour: RingRGB(hex: 0x38BDF8), fade: ink, dark: true)
    XCTAssertTrue(laps.beyond)
    XCTAssertEqual(laps.arcs[0].colour.hex, "#64b4c7")
    XCTAssertEqual(laps.arcs.last?.colour.hex, "#a0feff")
  }

  func testTracksFollowTheAppsGeometry() {
    let tracks = FoodRingLaps.tracks(size: 100)
    XCTAssertEqual(tracks.outer, FoodRingLaps.Track(radius: 43.75, width: 8.5))
    XCTAssertEqual(tracks.inner.radius, 32.275, accuracy: 1e-9)
    XCTAssertEqual(tracks.inner.width, 7.225, accuracy: 1e-9)
  }

  func testTheFoodWidgetsDialKeepsItsRingsApartAndInside() {
    XCTAssertEqual(FoodRingLaps.dial(size: 100, count: 0), [])
    XCTAssertEqual(FoodRingLaps.dial(size: 200, count: 1), [FoodRingLaps.Track(radius: 81, width: 30)])
    for count in 2...5 {
      let rings = FoodRingLaps.dial(size: 200, count: count)
      XCTAssertEqual(rings.count, count)
      XCTAssertEqual(rings[0].radius + rings[0].width / 2, 96, accuracy: 1e-9)
      for (outer, inner) in zip(rings, rings.dropFirst()) {
        XCTAssertEqual(outer.radius - outer.width / 2 - (inner.radius + inner.width / 2), 4, accuracy: 1e-9)
      }
      XCTAssertGreaterThanOrEqual(rings[count - 1].radius - rings[count - 1].width / 2, 8 - 1e-9)
    }
  }
}
