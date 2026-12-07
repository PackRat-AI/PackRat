import Foundation

/// The Gear Inventory and Shopping List routes. See
/// packages/api/src/routes/gear and packages/api/src/routes/shoppingList.
protocol GearSyncing: Sendable {
    func listGear() async throws -> [GearItem]
    func createGear(id: String, fields: GearItemPayload) async throws -> GearItem
    func updateGear(id: String, fields: GearItemPayload) async throws -> GearItem
    func deleteGear(id: String) async throws

    func listShopping() async throws -> [ShoppingListItem]
    func createShopping(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem
    func updateShopping(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem
    func deleteShopping(id: String) async throws
}

final class GearService: GearSyncing, Sendable {
    static let shared = GearService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    // MARK: Gear

    /// The user's gear. The first call for a user with packs fills the
    /// inventory from their pack items server-side.
    func listGear() async throws -> [GearItem] {
        try await api.send(Endpoint(.get, "/api/gear"), as: [GearItem].self)
    }

    /// Idempotent on `id`: a replayed create returns the existing row.
    func createGear(id: String, fields: GearItemPayload) async throws -> GearItem {
        let body = CreateGearItemRequest(id: id, fields: fields)
        return try await api.send(Endpoint(.post, "/api/gear", body: body))
    }

    /// Full-record update. `deleted: false` restores a deleted item.
    func updateGear(id: String, fields: GearItemPayload) async throws -> GearItem {
        try await api.send(Endpoint(.patch, "/api/gear/\(id)", body: fields))
    }

    func deleteGear(id: String) async throws {
        try await api.sendDiscarding(Endpoint(.delete, "/api/gear/\(id)"))
    }

    // MARK: Shopping List

    func listShopping() async throws -> [ShoppingListItem] {
        try await api.send(Endpoint(.get, "/api/shopping-list"), as: [ShoppingListItem].self)
    }

    func createShopping(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem {
        let body = CreateShoppingListItemRequest(id: id, fields: fields)
        return try await api.send(Endpoint(.post, "/api/shopping-list", body: body))
    }

    func updateShopping(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem {
        try await api.send(Endpoint(.patch, "/api/shopping-list/\(id)", body: fields))
    }

    func deleteShopping(id: String) async throws {
        try await api.sendDiscarding(Endpoint(.delete, "/api/shopping-list/\(id)"))
    }
}

extension GearSyncing {
    /// Restores (or re-sends) a gear item: PATCH, falling back to create when
    /// the server has never seen it — a create and delete that collapsed in the
    /// outbox before either reached the server.
    func upsertGear(id: String, fields: GearItemPayload) async throws -> GearItem {
        do {
            return try await updateGear(id: id, fields: fields)
        } catch let error where Self.isNotFound(error) {
            var created = try await createGear(id: id, fields: fields)
            if fields.deleted == false { created.deleted = false }
            return created
        }
    }

    /// Same as `upsertGear` for shopping entries. A create cannot carry the
    /// purchase fields, so a created row that should be purchased is followed
    /// by an update.
    func upsertShopping(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem {
        do {
            return try await updateShopping(id: id, fields: fields)
        } catch let error where Self.isNotFound(error) {
            return try await createShoppingThenApply(id: id, fields: fields)
        }
    }

    func createShoppingThenApply(id: String, fields: ShoppingListItemPayload) async throws -> ShoppingListItem {
        let created = try await createShopping(id: id, fields: fields)
        guard fields.purchasedAt != nil else { return created }
        return try await updateShopping(id: id, fields: fields)
    }

    static func isNotFound(_ error: Error) -> Bool {
        switch error {
        case PackRatError.notFound: true
        case PackRatError.httpError(let status, _): status == 404
        default: false
        }
    }
}
