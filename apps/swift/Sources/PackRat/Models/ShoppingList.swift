import Foundation

// MARK: - Shopping List
// Mirrors `ShoppingListItemSchema` in packages/schemas/src/shoppingList.ts.
// See docs/features/shopping-list.md.

/// Gear the user still needs to buy, synced to their account.
struct ShoppingListItem: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var userId: String?
    var name: String
    var category: String?
    var brand: String?
    var quantity: Int
    var weight: Double?
    var weightUnit: WeightUnit?
    var image: String?
    var estimatedPrice: Double?
    var notes: String?
    var catalogItemId: Int?
    var packId: String?
    var packItemId: String?
    var purchasedAt: String?
    var gearItemId: String?
    var deleted: Bool
    var createdAt: String?
    var updatedAt: String?

    init(
        id: String = UUID().uuidString.lowercased(),
        userId: String? = nil,
        name: String,
        category: String? = nil,
        brand: String? = nil,
        quantity: Int = 1,
        weight: Double? = nil,
        weightUnit: WeightUnit? = nil,
        image: String? = nil,
        estimatedPrice: Double? = nil,
        notes: String? = nil,
        catalogItemId: Int? = nil,
        packId: String? = nil,
        packItemId: String? = nil,
        purchasedAt: String? = nil,
        gearItemId: String? = nil,
        deleted: Bool = false,
        createdAt: String? = Date.iso8601Now(),
        updatedAt: String? = Date.iso8601Now()
    ) {
        self.id = id
        self.userId = userId
        self.name = name
        self.category = category
        self.brand = brand
        self.quantity = quantity
        self.weight = weight
        self.weightUnit = weightUnit
        self.image = image
        self.estimatedPrice = estimatedPrice
        self.notes = notes
        self.catalogItemId = catalogItemId
        self.packId = packId
        self.packItemId = packItemId
        self.purchasedAt = purchasedAt
        self.gearItemId = gearItemId
        self.deleted = deleted
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        userId = try? c.decodeIfPresent(String.self, forKey: .userId)
        name = try c.decode(String.self, forKey: .name)
        category = try? c.decodeIfPresent(String.self, forKey: .category)
        brand = try? c.decodeIfPresent(String.self, forKey: .brand)
        quantity = max(1, (try? c.decodeIfPresent(Int.self, forKey: .quantity)) ?? 1)
        weight = try? c.decodeIfPresent(Double.self, forKey: .weight)
        weightUnit = try? c.decodeIfPresent(WeightUnit.self, forKey: .weightUnit)
        image = try? c.decodeIfPresent(String.self, forKey: .image)
        estimatedPrice = try? c.decodeIfPresent(Double.self, forKey: .estimatedPrice)
        notes = try? c.decodeIfPresent(String.self, forKey: .notes)
        catalogItemId = try? c.decodeIfPresent(Int.self, forKey: .catalogItemId)
        packId = try? c.decodeIfPresent(String.self, forKey: .packId)
        packItemId = try? c.decodeIfPresent(String.self, forKey: .packItemId)
        purchasedAt = try? c.decodeIfPresent(String.self, forKey: .purchasedAt)
        gearItemId = try? c.decodeIfPresent(String.self, forKey: .gearItemId)
        deleted = (try? c.decodeIfPresent(Bool.self, forKey: .deleted)) ?? false
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
        updatedAt = try? c.decodeIfPresent(String.self, forKey: .updatedAt)
    }

    var isPurchased: Bool { purchasedAt != nil }
    var purchasedDate: Date? { purchasedAt?.toDate() }
    var createdDate: Date? { createdAt?.toDate() }

    var displayCategory: String {
        let trimmed = category?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? GearItem.uncategorized : trimmed
    }

    /// Estimated cost of every unit on the line.
    var lineTotal: Double? { estimatedPrice.map { $0 * Double(quantity) } }

    func displayWeight(in unit: AppWeightUnit) -> String {
        guard let weight, weight > 0 else { return "" }
        return unit.display(weight, from: weightUnit ?? .g)
    }

    static func priceText(_ value: Double) -> String {
        // Estimates come from catalog prices, which are in US dollars, so the
        // device's own currency would relabel them without converting.
        value.formatted(.currency(code: "USD"))
    }

    var payload: ShoppingListItemPayload {
        ShoppingListItemPayload(
            name: name,
            category: category,
            brand: brand,
            quantity: quantity,
            weight: weight,
            weightUnit: weightUnit?.rawValue,
            image: image,
            estimatedPrice: estimatedPrice,
            notes: notes,
            catalogItemId: catalogItemId,
            packId: packId,
            packItemId: packItemId,
            purchasedAt: purchasedAt,
            gearItemId: gearItemId
        )
    }

    /// A list entry prefilled from a catalog product.
    static func from(catalog item: CatalogItem) -> ShoppingListItem {
        ShoppingListItem(
            name: item.displayName,
            category: item.categories?.first?.catalogCategoryDisplayName,
            brand: item.displayBrand,
            weight: item.weight,
            weightUnit: item.weightUnit,
            image: item.primaryImage,
            estimatedPrice: item.price.flatMap { $0 > 0 ? $0 : nil },
            catalogItemId: item.id
        )
    }

    /// The owned gear a purchase creates, mirroring the server's
    /// `gearFromPurchase` so the inventory shows it before the server replies.
    func purchasedGear(id gearItemId: String, at purchasedAt: String) -> GearItem {
        GearItem(
            id: gearItemId,
            name: name,
            category: category,
            brand: brand,
            weight: weight ?? 0,
            weightUnit: weightUnit ?? .g,
            quantity: quantity,
            image: image,
            purchasePrice: estimatedPrice,
            purchaseDate: purchasedAt,
            notes: notes,
            catalogItemId: catalogItemId,
            packIds: packId.map { [$0] } ?? []
        )
    }
}

/// The full field set of a shopping list entry: the update body and the queued
/// outbox payload. Nulls are written explicitly, like `GearItemPayload`.
///
/// `purchasedAt` + `gearItemId` drive the purchase transition server-side:
/// setting `purchasedAt` creates the owned gear under `gearItemId`, clearing it
/// removes that gear again. Edits that leave the purchase state alone resend
/// the same value, which the server treats as no transition.
struct ShoppingListItemPayload: Codable, Sendable, Equatable {
    var name: String
    var category: String?
    var brand: String?
    var quantity: Int
    var weight: Double?
    var weightUnit: String?
    var image: String?
    var estimatedPrice: Double?
    var notes: String?
    var catalogItemId: Int?
    var packId: String?
    var packItemId: String?
    var purchasedAt: String?
    var gearItemId: String?
    /// Only set on a restore (`false`).
    var deleted: Bool? = nil

    enum CodingKeys: String, CodingKey {
        case name, category, brand, quantity, weight, weightUnit, image, estimatedPrice, notes
        case catalogItemId, packId, packItemId, purchasedAt, gearItemId, deleted
    }

    func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(category, forKey: .category)
        try c.encode(brand, forKey: .brand)
        try c.encode(quantity, forKey: .quantity)
        try c.encode(weight, forKey: .weight)
        try c.encode(weightUnit, forKey: .weightUnit)
        try c.encode(image, forKey: .image)
        try c.encode(estimatedPrice, forKey: .estimatedPrice)
        try c.encode(notes, forKey: .notes)
        try c.encode(catalogItemId, forKey: .catalogItemId)
        try c.encode(packId, forKey: .packId)
        try c.encode(packItemId, forKey: .packItemId)
        try c.encode(purchasedAt, forKey: .purchasedAt)
        // Only meaningful alongside a purchase; a null here on an unpurchased
        // edit is harmless but noisy, so leave it out then.
        if purchasedAt != nil { try c.encode(gearItemId, forKey: .gearItemId) }
        try c.encodeIfPresent(deleted, forKey: .deleted)
    }
}

/// POST /api/shopping-list body. The create schema has no purchase fields, so
/// those are stripped; the outbox follows a create with an update when a
/// queued create was folded together with a purchase.
struct CreateShoppingListItemRequest: Encodable {
    let id: String
    let fields: ShoppingListItemPayload

    enum CodingKeys: String, CodingKey {
        case id, name, category, brand, quantity, weight, weightUnit, image, estimatedPrice, notes
        case catalogItemId, packId, packItemId
    }

    func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(fields.name, forKey: .name)
        try c.encodeIfPresent(fields.category, forKey: .category)
        try c.encodeIfPresent(fields.brand, forKey: .brand)
        try c.encode(fields.quantity, forKey: .quantity)
        try c.encodeIfPresent(fields.weight, forKey: .weight)
        try c.encodeIfPresent(fields.weightUnit, forKey: .weightUnit)
        try c.encodeIfPresent(fields.image, forKey: .image)
        try c.encodeIfPresent(fields.estimatedPrice, forKey: .estimatedPrice)
        try c.encodeIfPresent(fields.notes, forKey: .notes)
        try c.encodeIfPresent(fields.catalogItemId, forKey: .catalogItemId)
        try c.encodeIfPresent(fields.packId, forKey: .packId)
        try c.encodeIfPresent(fields.packItemId, forKey: .packItemId)
    }
}
