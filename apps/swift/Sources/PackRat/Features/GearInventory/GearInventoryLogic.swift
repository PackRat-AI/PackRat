import Foundation

// Pure, view-free logic behind Gear Inventory: filtering, sorting, grouping,
// totals and the "is this already mine / already in that pack" checks. Kept
// apart from the views so it is unit tested (GearInventoryLogicTests).

enum GearSort: String, CaseIterable, Identifiable, Sendable {
    case name, weight, category, brand, dateAdded
    var id: String { rawValue }

    var label: String {
        switch self {
        case .name: "Name"
        case .weight: "Weight"
        case .category: "Category"
        case .brand: "Brand"
        case .dateAdded: "Date Added"
        }
    }

    /// The direction a sort starts in when chosen: heaviest and newest first,
    /// alphabetical otherwise.
    var defaultAscending: Bool {
        switch self {
        case .weight, .dateAdded: false
        default: true
        }
    }
}

struct GearSection: Identifiable, Equatable {
    let category: String
    let items: [GearItem]
    var id: String { category }
    var count: Int { items.count }
    var totalGrams: Double { items.reduce(0) { $0 + $1.totalWeightInGrams } }
}

struct GearInventoryQuery: Equatable {
    var searchText = ""
    var sort: GearSort = .name
    var ascending = true
    var groupByCategory = true
    /// Empty means every category.
    var categories: Set<String> = []
    /// Off: active gear only. On: retired gear only.
    var showsRetired = false

    var isFiltering: Bool { !categories.isEmpty || showsRetired || !trimmedSearch.isEmpty }

    private var trimmedSearch: String { searchText.trimmingCharacters(in: .whitespacesAndNewlines) }

    func matches(_ item: GearItem) -> Bool {
        guard !item.deleted, item.isRetired == showsRetired else { return false }
        if !categories.isEmpty, !categories.contains(item.displayCategory) { return false }
        let query = trimmedSearch
        guard !query.isEmpty else { return true }
        return [item.name, item.brand, item.category, item.notes]
            .compactMap { $0 }
            .contains { $0.localizedCaseInsensitiveContains(query) }
    }

    func apply(_ items: [GearItem]) -> [GearItem] {
        sorted(items.filter(matches))
    }

    func sorted(_ items: [GearItem]) -> [GearItem] {
        items.sorted { lhs, rhs in
            let order = compare(lhs, rhs)
            if order == .orderedSame {
                return lhs.name.localizedStandardCompare(rhs.name) == .orderedAscending
            }
            return ascending ? order == .orderedAscending : order == .orderedDescending
        }
    }

    private func compare(_ lhs: GearItem, _ rhs: GearItem) -> ComparisonResult {
        switch sort {
        case .name:
            return lhs.name.localizedStandardCompare(rhs.name)
        case .weight:
            return Self.compare(lhs.totalWeightInGrams, rhs.totalWeightInGrams)
        case .category:
            return lhs.displayCategory.localizedStandardCompare(rhs.displayCategory)
        case .brand:
            // Unbranded gear sorts after branded gear either way round.
            switch (lhs.brand?.trimmedNonEmpty, rhs.brand?.trimmedNonEmpty) {
            case let (l?, r?): return l.localizedStandardCompare(r)
            case (nil, nil): return .orderedSame
            case (nil, _): return ascending ? .orderedDescending : .orderedAscending
            case (_, nil): return ascending ? .orderedAscending : .orderedDescending
            }
        case .dateAdded:
            return Self.compare(
                lhs.createdDate?.timeIntervalSince1970 ?? 0,
                rhs.createdDate?.timeIntervalSince1970 ?? 0
            )
        }
    }

    private static func compare(_ lhs: Double, _ rhs: Double) -> ComparisonResult {
        lhs < rhs ? .orderedAscending : (lhs > rhs ? .orderedDescending : .orderedSame)
    }

    /// Category sections in alphabetical order, Uncategorized last, each
    /// holding its items in the chosen sort. One unnamed section when grouping
    /// is off.
    func sections(_ items: [GearItem]) -> [GearSection] {
        let visible = apply(items)
        guard groupByCategory else {
            return visible.isEmpty ? [] : [GearSection(category: "", items: visible)]
        }
        let grouped = Dictionary(grouping: visible, by: \.displayCategory)
        return grouped.keys
            .sorted { lhs, rhs in
                if lhs == GearItem.uncategorized { return false }
                if rhs == GearItem.uncategorized { return true }
                return lhs.localizedStandardCompare(rhs) == .orderedAscending
            }
            .map { GearSection(category: $0, items: grouped[$0] ?? []) }
    }
}

enum GearInventoryLogic {
    /// Item count and combined weight of active (not retired) gear.
    static func summary(of items: [GearItem]) -> (count: Int, totalGrams: Double) {
        let active = items.filter { !$0.deleted && !$0.isRetired }
        return (active.count, active.reduce(0) { $0 + $1.totalWeightInGrams })
    }

    /// Categories in use, alphabetical, for filter chips.
    static func categories(in items: [GearItem], includingRetired: Bool = false) -> [String] {
        let names = Set(items.filter { !$0.deleted && (includingRetired || !$0.isRetired) }.map(\.displayCategory))
        return names.sorted { lhs, rhs in
            if lhs == GearItem.uncategorized { return false }
            if rhs == GearItem.uncategorized { return true }
            return lhs.localizedStandardCompare(rhs) == .orderedAscending
        }
    }

    /// The owned item for a catalog product, matched on the product when there
    /// is one and otherwise on the name, the same identity the server uses to
    /// merge pack gear.
    static func owned(catalogItemId: Int?, name: String, in items: [GearItem]) -> GearItem? {
        let live = items.filter { !$0.deleted }
        if let catalogItemId, let match = live.first(where: { $0.catalogItemId == catalogItemId }) {
            return match
        }
        let key = normalized(name)
        guard !key.isEmpty else { return nil }
        return live.first { $0.catalogItemId == nil && normalized($0.name) == key }
    }

    /// Whether a pack already carries this gear: linked by id, or — for pack
    /// items loaded before they were linked — the same product or name.
    static func isInPack(_ gear: GearItem, items packItems: [PackItem]) -> Bool {
        packItems.contains { item in
            guard !item.deleted else { return false }
            if let linked = item.gearItemId { return linked == gear.id }
            if let catalogId = gear.catalogItemId, item.catalogItemId == catalogId { return true }
            return normalized(item.name) == normalized(gear.name)
        }
    }

    /// The packs that carry this gear: the server's list plus any pack this
    /// device linked since, restricted to packs that still exist when the
    /// pack list is known.
    static func packIds(for gear: GearItem, packs: [Pack]) -> [String] {
        var ids = gear.packIds
        for pack in packs where !ids.contains(pack.id) {
            if pack.activeItems.contains(where: { $0.gearItemId == gear.id }) { ids.append(pack.id) }
        }
        guard !packs.isEmpty else { return ids }
        let known = Set(packs.map(\.id))
        return ids.filter(known.contains)
    }

    static func normalized(_ name: String) -> String {
        name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }
}

extension String {
    var trimmedNonEmpty: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
