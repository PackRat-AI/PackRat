import Foundation

// MARK: - Gear Inventory
// Mirrors `GearItemSchema` in packages/schemas/src/gear.ts. See
// docs/features/gear-inventory.md.

enum GearItemStatus: String, Codable, CaseIterable, Sendable {
    case active
    case retired

    init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Self(rawValue: raw) ?? .active
    }

    var label: String {
        switch self {
        case .active: "Active"
        case .retired: "Retired"
        }
    }
}

/// A piece of gear the user owns, held once whether or not it is in a pack.
struct GearItem: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var userId: String?
    var name: String
    var category: String?
    var brand: String?
    var weight: Double
    var weightUnit: WeightUnit
    var quantity: Int
    var image: String?
    var purchasePrice: Double?
    var purchaseDate: String?
    var notes: String?
    var status: GearItemStatus
    var catalogItemId: Int?
    var deleted: Bool
    /// Packs (not deleted) that carry this item, as the server last reported.
    var packIds: [String]
    var createdAt: String?
    var updatedAt: String?

    init(
        id: String = UUID().uuidString.lowercased(),
        userId: String? = nil,
        name: String,
        category: String? = nil,
        brand: String? = nil,
        weight: Double = 0,
        weightUnit: WeightUnit = .g,
        quantity: Int = 1,
        image: String? = nil,
        purchasePrice: Double? = nil,
        purchaseDate: String? = nil,
        notes: String? = nil,
        status: GearItemStatus = .active,
        catalogItemId: Int? = nil,
        deleted: Bool = false,
        packIds: [String] = [],
        createdAt: String? = Date.iso8601Now(),
        updatedAt: String? = Date.iso8601Now()
    ) {
        self.id = id
        self.userId = userId
        self.name = name
        self.category = category
        self.brand = brand
        self.weight = weight
        self.weightUnit = weightUnit
        self.quantity = quantity
        self.image = image
        self.purchasePrice = purchasePrice
        self.purchaseDate = purchaseDate
        self.notes = notes
        self.status = status
        self.catalogItemId = catalogItemId
        self.deleted = deleted
        self.packIds = packIds
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        userId = try c.decodeIfPresent(String.self, forKey: .userId)
        name = try c.decode(String.self, forKey: .name)
        category = try c.decodeIfPresent(String.self, forKey: .category)
        brand = try c.decodeIfPresent(String.self, forKey: .brand)
        weight = (try? c.decodeIfPresent(Double.self, forKey: .weight)) ?? 0
        weightUnit = (try? c.decodeIfPresent(WeightUnit.self, forKey: .weightUnit)) ?? .g
        quantity = max(1, (try? c.decodeIfPresent(Int.self, forKey: .quantity)) ?? 1)
        image = try c.decodeIfPresent(String.self, forKey: .image)
        purchasePrice = try? c.decodeIfPresent(Double.self, forKey: .purchasePrice)
        purchaseDate = try? c.decodeIfPresent(String.self, forKey: .purchaseDate)
        notes = try c.decodeIfPresent(String.self, forKey: .notes)
        status = (try? c.decodeIfPresent(GearItemStatus.self, forKey: .status)) ?? .active
        catalogItemId = try? c.decodeIfPresent(Int.self, forKey: .catalogItemId)
        deleted = (try? c.decodeIfPresent(Bool.self, forKey: .deleted)) ?? false
        packIds = (try? c.decodeIfPresent([String].self, forKey: .packIds)) ?? []
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
        updatedAt = try? c.decodeIfPresent(String.self, forKey: .updatedAt)
    }

    var isRetired: Bool { status == .retired }

    /// One unit's weight in grams.
    var unitWeightInGrams: Double { weight * weightUnit.gramsPerUnit }
    /// Every unit together, in grams.
    var totalWeightInGrams: Double { unitWeightInGrams * Double(quantity) }

    var displayCategory: String {
        let trimmed = category?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? GearItem.uncategorized : trimmed
    }

    static let uncategorized = "Uncategorized"

    var createdDate: Date? { createdAt?.toDate() }
    var purchaseDateValue: Date? { purchaseDate?.toDate() }

    func displayWeight(in unit: AppWeightUnit) -> String {
        guard weight > 0 else { return "" }
        return unit.display(weight, from: weightUnit)
    }

    /// The record as the API's create/update body expects it.
    var payload: GearItemPayload {
        GearItemPayload(
            name: name,
            category: category,
            brand: brand,
            weight: weight,
            weightUnit: weightUnit.rawValue,
            quantity: quantity,
            image: image,
            purchasePrice: purchasePrice,
            purchaseDate: purchaseDate,
            notes: notes,
            status: status.rawValue,
            catalogItemId: catalogItemId
        )
    }

    /// A gear item prefilled from a catalog product.
    static func from(catalog item: CatalogItem, quantity: Int = 1) -> GearItem {
        GearItem(
            name: item.displayName,
            category: item.categories?.first?.catalogCategoryDisplayName,
            brand: item.displayBrand,
            weight: item.weight ?? 0,
            weightUnit: item.weightUnit ?? .g,
            quantity: quantity,
            image: item.primaryImage,
            purchasePrice: nil,
            catalogItemId: item.id
        )
    }
}

/// The full field set of a gear item, used as the create and update body and
/// as the queued outbox payload.
///
/// Every field is written, nulls included: updates are full-record, so clearing
/// a field (notes, brand) has to reach the server as `null` rather than being
/// left out and silently kept.
struct GearItemPayload: Codable, Sendable, Equatable {
    var name: String
    var category: String?
    var brand: String?
    var weight: Double
    var weightUnit: String
    var quantity: Int
    var image: String?
    var purchasePrice: Double?
    var purchaseDate: String?
    var notes: String?
    var status: String
    var catalogItemId: Int?
    /// Only set on a restore (`false`). Never sent on create.
    var deleted: Bool? = nil

    enum CodingKeys: String, CodingKey {
        case name, category, brand, weight, weightUnit, quantity, image
        case purchasePrice, purchaseDate, notes, status, catalogItemId, deleted
    }

    func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(category, forKey: .category)
        try c.encode(brand, forKey: .brand)
        try c.encode(weight, forKey: .weight)
        try c.encode(weightUnit, forKey: .weightUnit)
        try c.encode(quantity, forKey: .quantity)
        try c.encode(image, forKey: .image)
        try c.encode(purchasePrice, forKey: .purchasePrice)
        try c.encode(purchaseDate, forKey: .purchaseDate)
        try c.encode(notes, forKey: .notes)
        try c.encode(status, forKey: .status)
        try c.encode(catalogItemId, forKey: .catalogItemId)
        try c.encodeIfPresent(deleted, forKey: .deleted)
    }
}

/// POST /api/gear body: the client-minted id plus the full field set.
struct CreateGearItemRequest: Encodable {
    let id: String
    let fields: GearItemPayload

    func encode(to encoder: any Encoder) throws {
        var stripped = fields
        stripped.deleted = nil
        try stripped.encode(to: encoder)
        enum IdKey: String, CodingKey { case id }
        var c = encoder.container(keyedBy: IdKey.self)
        try c.encode(id, forKey: .id)
    }
}
