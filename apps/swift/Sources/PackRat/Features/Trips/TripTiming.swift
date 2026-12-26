import Foundation

/// Where a trip sits in time for the Trips list: Upcoming until its last day
/// has passed, then Past. Mirrors Android's `splitTripsByTiming` and
/// `countdownLabel` (`features/trips/utils/tripDateUtils.ts`).
enum TripTiming {
    enum Segment: String, CaseIterable, Identifiable {
        case upcoming, past
        var id: String { rawValue }
        var label: String {
            switch self {
            case .upcoming: "Upcoming"
            case .past: "Past"
            }
        }
    }

    /// The last calendar day a trip occupies: its end date, else its start date.
    static func lastDay(of trip: Trip, calendar: Calendar = .current) -> Date? {
        (trip.endDate?.toDate() ?? trip.startDate?.toDate()).map(calendar.startOfDay(for:))
    }

    /// Underway from its start date through its end date, inclusive. A trip
    /// with no end date is underway only on its start date.
    static func isUnderway(_ trip: Trip, now: Date, calendar: Calendar = .current) -> Bool {
        guard let start = trip.startDate?.toDate().map(calendar.startOfDay(for:)),
              let last = lastDay(of: trip, calendar: calendar)
        else { return false }
        let today = calendar.startOfDay(for: now)
        return start <= today && last >= today
    }

    /// Upcoming soonest first, Past most recent first. A trip in progress stays
    /// upcoming. An undated trip has not happened yet, so it is upcoming, after
    /// every dated one.
    static func split(_ trips: [Trip], now: Date, calendar: Calendar = .current) -> (upcoming: [Trip], past: [Trip]) {
        let today = calendar.startOfDay(for: now)
        var upcoming: [Trip] = []
        var past: [Trip] = []
        for trip in trips {
            if let last = lastDay(of: trip, calendar: calendar), last < today {
                past.append(trip)
            } else {
                upcoming.append(trip)
            }
        }
        upcoming.sort { a, b in
            switch (a.startDate?.toDate(), b.startDate?.toDate()) {
            case let (ta?, tb?): ta < tb
            case (.some, nil): true
            default: false
            }
        }
        past.sort { (lastDay(of: $0, calendar: calendar) ?? .distantPast) > (lastDay(of: $1, calendar: calendar) ?? .distantPast) }
        return (upcoming, past)
    }

    /// "Underway" for a trip in progress, else a countdown to its start
    /// ("Today", "Tomorrow", "In 6 days"). Nil for an undated trip.
    static func status(for trip: Trip, now: Date, calendar: Calendar = .current) -> String? {
        if isUnderway(trip, now: now, calendar: calendar) { return "Underway" }
        guard let start = trip.startDate?.toDate(),
              let days = calendar.dateComponents(
                  [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: start)
              ).day,
              days >= 0
        else { return nil }
        switch days {
        case 0: return "Today"
        case 1: return "Tomorrow"
        default: return "In \(days) days"
        }
    }
}
