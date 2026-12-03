import Foundation
import SwiftData

/// The Shopping List as it was before it synced: device-only rows.
///
/// Kept in the SwiftData schema only so existing stores open and
/// `ShoppingListViewModel` can carry their entries onto the account once,
/// after which the rows are deleted.
@Model
final class ShoppingItem {
    var id: String
    var name: String
    var notes: String?
    var category: String?
    var estimatedPrice: Double?
    var isPurchased: Bool
    var addedAt: Date

    init(name: String, notes: String? = nil, category: String? = nil, estimatedPrice: Double? = nil) {
        self.id = UUID().uuidString
        self.name = name
        self.notes = notes
        self.category = category
        self.estimatedPrice = estimatedPrice
        self.isPurchased = false
        self.addedAt = Date()
    }
}
