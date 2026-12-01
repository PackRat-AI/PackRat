import Foundation
import SwiftData

/// On-device copy of a park visit or summit added by hand. See `CachedTripGoal`.
@Model
final class CachedTripStatsEntry {
    @Attribute(.unique) var id: String
    var jsonData: Data?
    var cachedAt: Date
    /// The account this row belongs to; `nil` for guest data. Optional so
    /// stores written by earlier builds migrate without a mapping model.
    /// See `AccountScope`.
    var ownerUserId: String?

    init(from entry: TripStatsEntry, ownerUserId: String? = AccountScope.currentOwnerId) {
        self.ownerUserId = ownerUserId
        self.id = entry.id
        self.jsonData = try? JSONEncoder().encode(entry)
        self.cachedAt = Date()
    }

    func toEntry() -> TripStatsEntry? {
        guard let jsonData else { return nil }
        return try? JSONDecoder().decode(TripStatsEntry.self, from: jsonData)
    }
}
