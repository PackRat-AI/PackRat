import Foundation

/// Where a pack's weight comes from: base, worn, consumable and total, then the
/// split by category and the heaviest items. Mirrors Android's
/// `features/packs/utils/weightAnalysis.ts` so both apps classify and rank a
/// pack the same way.
struct WeightAnalysis {
    /// Base weight classes, by the usual gear-list thresholds in pounds.
    enum BaseClass: Equatable {
        case superUltralight, ultralight, lightweight, traditional

        static let gramsPerPound = 453.59237
        static let superUltralightLimit = 5 * gramsPerPound
        static let ultralightLimit = 10 * gramsPerPound
        static let lightweightLimit = 20 * gramsPerPound

        init(baseGrams: Double) {
            switch baseGrams {
            case ..<Self.superUltralightLimit: self = .superUltralight
            case ..<Self.ultralightLimit: self = .ultralight
            case ..<Self.lightweightLimit: self = .lightweight
            default: self = .traditional
            }
        }

        var label: String {
            switch self {
            case .superUltralight: "Super ultralight"
            case .ultralight: "Ultralight"
            case .lightweight: "Lightweight"
            case .traditional: "Traditional"
            }
        }

        /// What the classes mean, in the unit system the user reads weights in.
        static func explanation(metric: Bool) -> String {
            let limits = metric
                ? "Super ultralight is under 2.3 kg, ultralight is under 4.5 kg, lightweight is under 9 kg"
                : "Super ultralight is under 5 lb, ultralight is under 10 lb, lightweight is under 20 lb"
            return "Base weight is everything you carry except worn items, food, water and fuel. \(limits), and anything heavier is traditional."
        }
    }

    struct WeightedItem: Identifiable {
        let item: PackItem
        let grams: Double
        /// Share of the category the item sits in, 0–1.
        let shareOfCategory: Double
        /// Share of the analysed weight, 0–1.
        let shareOfTotal: Double

        var id: String { item.id }
    }

    struct Category: Identifiable {
        let name: String
        let grams: Double
        let share: Double
        /// Heaviest first.
        let items: [WeightedItem]

        var id: String { name }
    }

    struct Slice: Equatable, Identifiable {
        let name: String
        let grams: Double
        let share: Double
        let isOther: Bool

        var id: String { name }
    }

    static let uncategorized = "Uncategorized"
    static let otherSlice = "Other"
    static let maxNamedSlices = 5
    static let heaviestCount = 5

    let baseGrams: Double
    let wornGrams: Double
    let consumableGrams: Double
    var totalGrams: Double { baseGrams + wornGrams + consumableGrams }
    var baseClass: BaseClass { BaseClass(baseGrams: baseGrams) }
    /// Grams the category breakdown covers: base only, or everything carried.
    let analysedGrams: Double
    /// Heaviest first.
    let categories: [Category]
    /// The heaviest categories by name, the rest folded into one Other slice.
    let slices: [Slice]
    /// Heaviest first.
    let heaviestItems: [WeightedItem]

    /// A worn item that is also consumable counts as worn. With
    /// `includeWornAndConsumable` off, the category and item breakdown covers
    /// base gear only.
    init(items: [PackItem], includeWornAndConsumable: Bool) {
        var base = 0.0, worn = 0.0, consumable = 0.0
        var analysed: [(item: PackItem, grams: Double)] = []
        for item in items {
            let grams = Self.grams(of: item)
            if item.worn { worn += grams } else if item.consumable { consumable += grams } else { base += grams }
            if includeWornAndConsumable || (!item.worn && !item.consumable) {
                analysed.append((item, grams))
            }
        }
        baseGrams = base
        wornGrams = worn
        consumableGrams = consumable

        let whole = analysed.reduce(0) { $0 + $1.grams }
        analysedGrams = whole

        let byCategory = Dictionary(grouping: analysed) { entry -> String in
            let name = entry.item.category?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return name.isEmpty ? Self.uncategorized : name
        }
        let categories = byCategory
            .map { name, entries in Self.category(named: name, entries: entries, analysedGrams: whole) }
            .sorted(by: Self.heavierCategoryFirst)
        self.categories = categories

        // Folding a single leftover category into "Other" only renames it, so
        // Other appears only when it groups two or more.
        let named = categories.count > Self.maxNamedSlices + 1 ? Self.maxNamedSlices : categories.count
        var slices = categories.prefix(named).map {
            Slice(name: $0.name, grams: $0.grams, share: $0.share, isOther: false)
        }
        let rest = categories.dropFirst(named)
        if !rest.isEmpty {
            let grams = rest.reduce(0) { $0 + $1.grams }
            slices.append(Slice(name: Self.otherSlice, grams: grams, share: Self.share(grams, of: whole), isOther: true))
        }
        self.slices = slices.filter { $0.grams > 0 }

        heaviestItems = Array(categories.flatMap(\.items).sorted(by: Self.heavierItemFirst).prefix(Self.heaviestCount))
    }

    private static func category(
        named name: String, entries: [(item: PackItem, grams: Double)], analysedGrams whole: Double
    ) -> Category {
        let grams = entries.reduce(0) { $0 + $1.grams }
        let items = entries.map { entry in
            WeightedItem(item: entry.item, grams: entry.grams,
                         shareOfCategory: share(entry.grams, of: grams),
                         shareOfTotal: share(entry.grams, of: whole))
        }
        return Category(name: name, grams: grams, share: share(grams, of: whole),
                        items: items.sorted(by: heavierItemFirst))
    }

    private static func heavierItemFirst(_ a: WeightedItem, _ b: WeightedItem) -> Bool {
        if a.grams != b.grams { return a.grams > b.grams }
        return a.item.name.localizedCompare(b.item.name) == .orderedAscending
    }

    private static func heavierCategoryFirst(_ a: Category, _ b: Category) -> Bool {
        if a.grams != b.grams { return a.grams > b.grams }
        return a.name.localizedCompare(b.name) == .orderedAscending
    }

    static func grams(of item: PackItem) -> Double {
        let grams = item.weightInGrams * Double(item.effectiveQuantity)
        return grams.isFinite && grams > 0 ? grams : 0
    }

    static func share(_ part: Double, of whole: Double) -> Double {
        whole > 0 ? part / whole : 0
    }

    /// A 0–1 share as a whole percent, showing "<1%" rather than a misleading
    /// 0% for a sliver.
    static func formatShare(_ share: Double) -> String {
        guard share > 0 else { return "0%" }
        let percent = Int((share * 100).rounded())
        return percent == 0 ? "<1%" : "\(percent)%"
    }
}
