import Foundation

/// How long a trip runs, as gap analysis asks it. Mirrors Android's
/// `TRIP_LENGTHS` (`features/packs/utils/gapAnalysis.ts`).
enum GapTripLength: String, CaseIterable, Identifiable, Sendable {
    case day, overnight, fewNights, week

    var id: String { rawValue }

    var label: String {
        switch self {
        case .day: "Day trip"
        case .overnight: "1 night"
        case .fewNights: "2–3 nights"
        case .week: "4+ nights"
        }
    }

    /// Days sent with the analysis.
    var days: Int {
        switch self {
        case .day: 1
        case .overnight: 2
        case .fewNights: 4
        case .week: 7
        }
    }

    /// The length a trip's dates add up to, by nights away. Nil without a start date.
    static func forDates(start: String?, end: String?, calendar: Calendar = .current) -> GapTripLength? {
        guard let startDate = start.flatMap(tripDate).map(calendar.startOfDay(for:)) else { return nil }
        let endDate = end.flatMap(tripDate).map(calendar.startOfDay(for:)) ?? startDate
        let nights = max(0, calendar.dateComponents([.day], from: startDate, to: endDate).day ?? 0)
        switch nights {
        case 0: return .day
        case 1: return .overnight
        case 2...3: return .fewNights
        default: return .week
        }
    }

    /// A stored trip date as an instant: an ISO date-time, or a bare
    /// YYYY-MM-DD read as that day in the user's time zone.
    static func tripDate(_ iso: String) -> Date? {
        if let date = iso.toDate() { return date }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: String(iso.prefix(10)))
    }

}

/// The trip a pack is checked against.
struct GapTripContext: Equatable, Sendable {
    var activity: TripActivity
    var destination: String?
    var tripLength: GapTripLength

    /// Starts from the pack: the activity its category implies, one night, no place.
    init(pack: Pack?) {
        activity = Self.activity(for: pack?.category)
        destination = nil
        tripLength = .overnight
    }

    /// A planned trip's details over the current ones, keeping any the trip doesn't set.
    func applying(_ trip: Trip) -> GapTripContext {
        var next = self
        if let planned = trip.plannedActivity, planned != .other { next.activity = planned }
        if let name = trip.location?.name, !name.isEmpty { next.destination = name }
        if let length = GapTripLength.forDates(start: trip.startDate, end: trip.endDate) { next.tripLength = length }
        return next
    }

    static func activity(for category: PackCategory?) -> TripActivity {
        switch category {
        case .waterSports: .paddling
        case .hiking: .hiking
        case .backpacking: .backpacking
        case .camping: .camping
        case .climbing: .climbing
        case .skiing: .skiing
        default: .hiking
        }
    }
}

/// Result sections in order. A suggestion with no priority reads as optional.
enum GapPriority: String, CaseIterable, Identifiable {
    case mustHave = "must-have"
    case niceToHave = "nice-to-have"
    case optional

    var id: String { rawValue }

    var title: String {
        switch self {
        case .mustHave: "Essential"
        case .niceToHave: "Recommended"
        case .optional: "Optional"
        }
    }
}

extension GapSuggestion {
    var section: GapPriority { priority.flatMap(GapPriority.init(rawValue:)) ?? .optional }
}

/// Items gap analysis added to a pack, so the confirmation can undo them.
struct GapAddition: Identifiable, Equatable {
    let id = UUID()
    let packId: String
    let packName: String
    let itemIds: [String]

    var message: String {
        "Added \(itemIds.count) \(itemIds.count == 1 ? "item" : "items") to \(packName)"
    }
}
