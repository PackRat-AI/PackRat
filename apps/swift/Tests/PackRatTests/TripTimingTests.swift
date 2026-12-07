import Foundation
import Testing
@testable import PackRat

@Suite("TripTiming")
struct TripTimingTests {
    private let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Denver")!
        return calendar
    }()

    private func date(_ m: Int, _ d: Int, _ h: Int = 12) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: m, day: d, hour: h))!
    }

    private var now: Date { date(10, 15) }

    private func trip(_ id: String, start: Date?, end: Date? = nil) -> Trip {
        Trip(id: id, name: id, description: nil, notes: nil, location: nil,
             startDate: start?.iso8601String(), endDate: end?.iso8601String(), userId: nil, packId: nil,
             checklist: nil, deleted: false, createdAt: nil, updatedAt: nil)
    }

    @Test("upcoming runs soonest first with undated trips last; past runs most recent first")
    func splitsAndSorts() {
        let trips = [
            trip("later", start: date(11, 1)),
            trip("undated", start: nil),
            trip("soon", start: date(10, 20)),
            trip("longAgo", start: date(8, 1), end: date(8, 3)),
            trip("lastWeek", start: date(10, 5), end: date(10, 8)),
        ]
        let split = TripTiming.split(trips, now: now, calendar: calendar)
        #expect(split.upcoming.map(\.id) == ["soon", "later", "undated"])
        #expect(split.past.map(\.id) == ["lastWeek", "longAgo"])
    }

    @Test("a trip in progress stays upcoming until its end date passes")
    func underwayStaysUpcoming() {
        let underway = trip("underway", start: date(10, 12), end: date(10, 18))
        let split = TripTiming.split([underway], now: now, calendar: calendar)
        #expect(split.upcoming.map(\.id) == ["underway"])
        #expect(TripTiming.isUnderway(underway, now: now, calendar: calendar))
        #expect(TripTiming.status(for: underway, now: now, calendar: calendar) == "Underway")

        let endsToday = trip("endsToday", start: date(10, 12), end: date(10, 15, 8))
        #expect(TripTiming.split([endsToday], now: now, calendar: calendar).upcoming.count == 1)
        #expect(TripTiming.split([endsToday], now: date(10, 16), calendar: calendar).past.count == 1)
    }

    @Test("a single-day trip with no end date is underway only on its start day")
    func singleDay() {
        let today = trip("today", start: date(10, 15, 7))
        #expect(TripTiming.isUnderway(today, now: now, calendar: calendar))
        #expect(!TripTiming.isUnderway(today, now: date(10, 16), calendar: calendar))
        #expect(TripTiming.split([today], now: date(10, 16), calendar: calendar).past.count == 1)
    }

    @Test("countdown reads Tomorrow, then In N days")
    func countdown() {
        #expect(TripTiming.status(for: trip("t", start: date(10, 16, 6)), now: now, calendar: calendar) == "Tomorrow")
        #expect(TripTiming.status(for: trip("t", start: date(10, 21)), now: now, calendar: calendar) == "In 6 days")
        #expect(TripTiming.status(for: trip("t", start: nil), now: now, calendar: calendar) == nil)
    }
}
