import Foundation

// Pure logic behind the Shopping List (ShoppingListLogicTests).

enum ShoppingSort: String, CaseIterable, Identifiable, Sendable {
    case category, price, name, dateAdded
    var id: String { rawValue }

    var label: String {
        switch self {
        case .category: "Category"
        case .price: "Price"
        case .name: "Name"
        case .dateAdded: "Date Added"
        }
    }
}

struct ShoppingSection: Identifiable, Equatable {
    /// Empty when the list is not grouped by category.
    let title: String
    let items: [ShoppingListItem]
    var id: String { title }
}

struct ShoppingListQuery: Equatable {
    var searchText = ""
    var sort: ShoppingSort = .category

    func matches(_ item: ShoppingListItem) -> Bool {
        guard !item.deleted else { return false }
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return true }
        return [item.name, item.brand, item.notes]
            .compactMap { $0 }
            .contains { $0.localizedCaseInsensitiveContains(query) }
    }

    /// Items still to buy. Grouped by category when sorting by category
    /// (alphabetical, Uncategorized last, names within); otherwise one section
    /// in the chosen order.
    func toBuySections(_ items: [ShoppingListItem]) -> [ShoppingSection] {
        let toBuy = items.filter { !$0.isPurchased && matches($0) }
        guard !toBuy.isEmpty else { return [] }
        switch sort {
        case .category:
            let grouped = Dictionary(grouping: toBuy, by: \.displayCategory)
            return grouped.keys
                .sorted { lhs, rhs in
                    if lhs == GearItem.uncategorized { return false }
                    if rhs == GearItem.uncategorized { return true }
                    return lhs.localizedStandardCompare(rhs) == .orderedAscending
                }
                .map { key in
                    ShoppingSection(title: key, items: (grouped[key] ?? []).sorted(by: Self.byName))
                }
        case .price:
            // Most expensive first; unpriced items last.
            let sorted = toBuy.sorted { lhs, rhs in
                switch (lhs.lineTotal, rhs.lineTotal) {
                case let (l?, r?): return l == r ? Self.byName(lhs, rhs) : l > r
                case (nil, nil): return Self.byName(lhs, rhs)
                case (nil, _): return false
                case (_, nil): return true
                }
            }
            return [ShoppingSection(title: "", items: sorted)]
        case .name:
            return [ShoppingSection(title: "", items: toBuy.sorted(by: Self.byName))]
        case .dateAdded:
            let sorted = toBuy.sorted {
                ($0.createdDate ?? .distantPast) > ($1.createdDate ?? .distantPast)
            }
            return [ShoppingSection(title: "", items: sorted)]
        }
    }

    /// Purchased items, newest purchase first.
    func purchased(_ items: [ShoppingListItem]) -> [ShoppingListItem] {
        items
            .filter { $0.isPurchased && matches($0) }
            .sorted { ($0.purchasedDate ?? .distantPast) > ($1.purchasedDate ?? .distantPast) }
    }

    private static func byName(_ lhs: ShoppingListItem, _ rhs: ShoppingListItem) -> Bool {
        lhs.name.localizedStandardCompare(rhs.name) == .orderedAscending
    }
}

enum ShoppingListLogic {
    /// Estimated cost of everything still to buy, ignoring search.
    static func estimatedTotal(of items: [ShoppingListItem]) -> Double {
        items.filter { !$0.deleted && !$0.isPurchased }.compactMap(\.lineTotal).reduce(0, +)
    }

    static func remainingCount(of items: [ShoppingListItem]) -> Int {
        items.filter { !$0.deleted && !$0.isPurchased }.count
    }

    /// The entry already on the list for a catalog product, if any, so adding
    /// it again opens the existing one instead.
    static func existing(catalogItemId: Int, in items: [ShoppingListItem]) -> ShoppingListItem? {
        items.first { !$0.deleted && !$0.isPurchased && $0.catalogItemId == catalogItemId }
    }
}
