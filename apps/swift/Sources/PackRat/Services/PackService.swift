import Foundation

final class PackService: Sendable {
    static let shared = PackService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    func listPacks(page: Int = 1, limit: Int = 30, includePublic: Bool = false) async throws -> [Pack] {
        let endpoint = Endpoint(.get, "/api/packs", query: [
            "page": "\(page)", "limit": "\(limit)",
            "includePublic": includePublic ? "1" : "0",
        ])
        return try await api.send(endpoint)
    }

    /// Explore: other people's public packs, newest first. Never includes the
    /// caller's own packs, public or private — those live in My Packs.
    /// `search` matches pack names, case-insensitively; `category` narrows to
    /// one category. Both apply server-side, across every page.
    func explorePacks(
        limit: Int = 50,
        offset: Int = 0,
        search: String? = nil,
        category: PackCategory? = nil
    ) async throws -> [Pack] {
        try await api.send(Self.exploreEndpoint(
            limit: limit, offset: offset, search: search, category: category
        ))
    }

    /// Copies a pack into a new private pack the caller owns, items included.
    ///
    /// `newId` is caller-supplied so a retried request replays the same copy
    /// instead of making a second one.
    func duplicatePack(_ packId: String, newId: String) async throws -> Pack {
        try await api.send(Self.duplicateEndpoint(packId: packId, newId: newId))
    }

    static func exploreEndpoint(
        limit: Int,
        offset: Int,
        search: String? = nil,
        category: PackCategory? = nil
    ) -> Endpoint {
        let trimmed = search?.trimmingCharacters(in: .whitespacesAndNewlines)
        return Endpoint(.get, "/api/packs/explore", query: [
            "limit": "\(limit)",
            "offset": "\(offset)",
            "search": trimmed?.isEmpty == false ? trimmed : nil,
            "category": category?.rawValue,
        ])
    }

    static func duplicateEndpoint(packId: String, newId: String) -> Endpoint {
        Endpoint(.post, "/api/packs/\(packId)/duplicate", body: DuplicatePackRequest(id: newId))
    }

    /// One pack with its items. Someone else's pack only comes back while it is
    /// public; otherwise the server answers not found.
    func getPack(_ packId: String) async throws -> Pack {
        try await api.send(Endpoint(.get, "/api/packs/\(packId)"))
    }

    /// `id` is caller-supplied so an offline-created pack keeps the same identity
    /// when the outbox replays its create against the server.
    func createPack(id: String = UUID().uuidString.lowercased(), name: String, description: String? = nil, category: String? = nil, isPublic: Bool = false) async throws -> Pack {
        let now = Date.iso8601Now()
        let body = CreatePackRequest(
            id: id,
            name: name,
            description: description,
            category: category,
            isPublic: isPublic,
            localCreatedAt: now,
            localUpdatedAt: now
        )
        let endpoint = Endpoint(.post, "/api/packs", body: body)
        return try await api.send(endpoint)
    }

    func updatePack(_ packId: String, name: String? = nil, description: String? = nil, category: String? = nil, isPublic: Bool? = nil) async throws -> Pack {
        let body = UpdatePackRequest(
            name: name,
            description: description,
            category: category,
            isPublic: isPublic,
            localUpdatedAt: Date.iso8601Now()
        )
        let endpoint = Endpoint(.put, "/api/packs/\(packId)", body: body)
        return try await api.send(endpoint)
    }

    func deletePack(_ packId: String) async throws {
        let endpoint = Endpoint(.delete, "/api/packs/\(packId)")
        try await api.sendDiscarding(endpoint)
    }

    func addItem(to packId: String, id: String = UUID().uuidString.lowercased(), name: String, weight: Double? = nil, weightUnit: String? = nil, quantity: Int? = nil, category: String? = nil, consumable: Bool? = nil, worn: Bool? = nil, notes: String? = nil, catalogItemId: Int? = nil, image: String? = nil, gearItemId: String? = nil) async throws -> PackItem {
        let body = CreatePackItemRequest(
            id: id,
            name: name,
            weight: weight,
            weightUnit: weightUnit,
            quantity: quantity,
            category: category,
            consumable: consumable,
            worn: worn,
            notes: notes,
            catalogItemId: catalogItemId,
            image: image,
            gearItemId: gearItemId
        )
        let endpoint = Endpoint(.post, "/api/packs/\(packId)/items", body: body)
        return try await api.send(endpoint)
    }

    func updateItem(_ itemId: String, in packId: String, name: String? = nil, weight: Double? = nil, weightUnit: String? = nil, quantity: Int? = nil, category: String? = nil, consumable: Bool? = nil, worn: Bool? = nil, notes: String? = nil, image: PackItemPhotoEdit = .keep) async throws -> PackItem {
        let body = UpdatePackItemRequest(
            name: name,
            weight: weight,
            weightUnit: weightUnit,
            quantity: quantity,
            category: category,
            consumable: consumable,
            worn: worn,
            notes: notes,
            image: image
        )
        // Item routes are keyed by item ID alone — `/api/packs/items/:itemId`,
        // not nested under the pack. `packId` stays in the signature because
        // callers use it to locate the item in local state.
        let endpoint = Endpoint(.patch, "/api/packs/items/\(itemId)", body: body)
        return try await api.send(endpoint)
    }

    func deleteItem(_ itemId: String, from packId: String) async throws {
        let endpoint = Endpoint(.delete, "/api/packs/items/\(itemId)")
        try await api.sendDiscarding(endpoint)
    }

    func analyzeGaps(
        packId: String,
        destination: String? = nil,
        tripType: String? = nil,
        duration: Int? = nil,
        startDate: String? = nil,
        endDate: String? = nil
    ) async throws -> GapAnalysisResult {
        struct Body: Encodable {
            let destination: String?
            let tripType: String?
            let duration: Int?
            /// YYYY-MM-DD, so the check knows the season.
            let startDate: String?
            let endDate: String?
        }
        let endpoint = Endpoint(.post, "/api/packs/\(packId)/gap-analysis",
                                body: Body(destination: destination, tripType: tripType, duration: duration,
                                           startDate: startDate, endDate: endDate))
        return try await api.send(endpoint)
    }
}

struct DuplicatePackRequest: Encodable, Sendable {
    let id: String
}
