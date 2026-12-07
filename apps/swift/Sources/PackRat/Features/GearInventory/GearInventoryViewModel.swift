import Foundation
import Observation
import Sentry
import SwiftData

/// The user's owned gear, synced through `/api/gear`.
///
/// Same offline model as packs (docs/features/offline-sync.md): every write is
/// applied locally first with a client-minted id, sent at once when the server
/// is reachable, and queued in the outbox otherwise or when the send fails.
@Observable
@MainActor
final class GearInventoryViewModel {
    private(set) var items: [GearItem] = []
    private(set) var isLoading = false
    /// True once a load has finished (from the server, or the cache offline),
    /// so the empty state never flashes before the first answer.
    private(set) var hasLoaded = false
    var error: String?

    private let service: any GearSyncing
    private let outbox: OutboxService
    private let cache: RecordCache<GearItem>
    private var loadedOwner: String?
    private let lane = SyncLane()

    init(service: (any GearSyncing)? = nil, outbox: OutboxService? = nil,
         cache: RecordCache<GearItem> = RecordCache(name: "gear")) {
        self.service = service ?? GearService.shared
        self.outbox = outbox ?? .shared
        self.cache = cache
    }

    private var canReachServer: Bool {
        NetworkMonitor.shared.isConnected && KeychainService.shared.sessionToken != nil
    }

    // MARK: Reading

    func item(withId id: String) -> GearItem? { items.first { $0.id == id } }

    /// The gear the user owns for a catalog product, if any.
    func owned(catalogItemId: Int?, name: String) -> GearItem? {
        GearInventoryLogic.owned(catalogItemId: catalogItemId, name: name, in: items)
    }

    var activeItems: [GearItem] { items.filter { !$0.deleted && !$0.isRetired } }

    // MARK: Loading

    func load(context: ModelContext? = nil) async {
        let owner = AccountScope.currentOwnerId
        if loadedOwner != owner {
            loadedOwner = owner
            items = cache.load(owner: owner) ?? []
            hasLoaded = !items.isEmpty
        }
        guard canReachServer else {
            hasLoaded = true
            return
        }
        isLoading = true
        defer {
            isLoading = false
            hasLoaded = true
        }
        do {
            let fresh = try await service.listGear()
            items = Self.reconcile(server: fresh, local: items, pending: OutboxPending.ids(.gearItem, context: context))
            error = nil
            persist()
        } catch {
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "gearInventory", key: "feature")
                scope.setTag(value: "load", key: "action")
            }
            if items.isEmpty { self.error = error.localizedDescription }
        }
    }

    /// The server list, plus local items whose create or restore is still
    /// queued, minus items whose delete is still queued.
    nonisolated static func reconcile(server: [GearItem], local: [GearItem], pending: OutboxPending) -> [GearItem] {
        var result = server.filter { !$0.deleted && !pending.deletes.contains($0.id) }
        let serverIds = Set(server.map(\.id))
        for item in local where !serverIds.contains(item.id) && pending.upserts.contains(item.id) {
            result.append(item)
        }
        // A queued edit is newer than what the server sent.
        for (index, item) in result.enumerated() where pending.upserts.contains(item.id) {
            if let mine = local.first(where: { $0.id == item.id }) {
                var merged = mine
                merged.packIds = item.packIds
                result[index] = merged
            }
        }
        return result
    }

    // MARK: Writing

    /// Adds gear and returns the stored copy. The send to the server runs
    /// behind, so the caller can confirm at once.
    @discardableResult
    func add(_ item: GearItem, context: ModelContext? = nil) async -> GearItem {
        var local = item
        local.deleted = false
        items.append(local)
        persist()
        lane.run { [self] in
            guard canReachServer else { return enqueue(.create, local, context: context) }
            do {
                let saved = try await service.createGear(id: local.id, fields: local.payload)
                if self.item(withId: local.id) != nil { replace(saved, keepingPacksFrom: local) }
            } catch {
                enqueue(.create, local, context: context)
            }
        }
        return local
    }

    func update(_ item: GearItem, context: ModelContext? = nil) async {
        var local = item
        local.updatedAt = Date.iso8601Now()
        replace(local, keepingPacksFrom: nil)
        lane.run { [self] in
            guard canReachServer else { return enqueue(.update, local, context: context) }
            do {
                let saved = try await service.updateGear(id: local.id, fields: local.payload)
                // A newer edit made while this one was in flight wins.
                if self.item(withId: local.id)?.updatedAt == local.updatedAt {
                    replace(saved, keepingPacksFrom: local)
                }
            } catch {
                enqueue(.update, local, context: context)
            }
        }
    }

    func update(ids: Set<String>, context: ModelContext? = nil, _ change: (inout GearItem) -> Void) async {
        for id in ids {
            guard var item = item(withId: id) else { continue }
            change(&item)
            await update(item, context: context)
        }
    }

    /// Removes gear and returns what was removed, for Undo.
    @discardableResult
    func delete(ids: Set<String>, context: ModelContext? = nil) async -> [GearItem] {
        let removed = items.filter { ids.contains($0.id) }
        items.removeAll { ids.contains($0.id) }
        persist()
        lane.run { [self] in
            for item in removed {
                if canReachServer {
                    do {
                        try await service.deleteGear(id: item.id)
                        continue
                    } catch {}
                }
                outbox.enqueue(entityType: .gearItem, entityId: item.id, operation: .delete, context: context)
            }
        }
        return removed
    }

    /// Undo for `delete`.
    func restore(_ removed: [GearItem], context: ModelContext? = nil) async {
        for item in removed where !items.contains(where: { $0.id == item.id }) {
            items.append(item)
        }
        persist()
        lane.run { [self] in
            for item in removed {
                // Still queued: dropping the delete is the whole restore.
                if OutboxPending.cancelDelete(of: item.id, context: context, outbox: outbox) { continue }
                var payload = item.payload
                payload.deleted = false
                if canReachServer {
                    do {
                        _ = try await service.upsertGear(id: item.id, fields: payload)
                        continue
                    } catch {}
                }
                outbox.enqueue(
                    entityType: .gearItem, entityId: item.id, operation: .update,
                    payload: OutboxService.encode(payload), context: context
                )
            }
        }
    }

    /// A copy to edit, for a second of something similar.
    func duplicate(_ item: GearItem, context: ModelContext? = nil) async -> GearItem {
        var copy = item
        copy = GearItem(
            name: item.name, category: item.category, brand: item.brand, weight: item.weight,
            weightUnit: item.weightUnit, quantity: item.quantity, image: item.image,
            purchasePrice: item.purchasePrice, purchaseDate: item.purchaseDate, notes: item.notes,
            status: .active, catalogItemId: item.catalogItemId
        )
        return await add(copy, context: context)
    }

    // MARK: Local-only changes made on the server's behalf

    /// Gear the server created itself (a Shopping List purchase), shown at once.
    func insertLocal(_ item: GearItem) {
        guard !items.contains(where: { $0.id == item.id }) else { return }
        items.append(item)
        persist()
    }

    func removeLocal(id: String) {
        items.removeAll { $0.id == id }
        persist()
    }

    /// Records that a pack now carries this gear, ahead of the next load.
    func noteLinked(gearId: String, packId: String) {
        guard let index = items.firstIndex(where: { $0.id == gearId }),
              !items[index].packIds.contains(packId) else { return }
        items[index].packIds.append(packId)
        persist()
    }

    func noteUnlinked(gearId: String, packId: String) {
        guard let index = items.firstIndex(where: { $0.id == gearId }) else { return }
        items[index].packIds.removeAll { $0 == packId }
        persist()
    }

    // MARK: Helpers

    private func replace(_ item: GearItem, keepingPacksFrom local: GearItem?) {
        var stored = item
        if let local, stored.packIds.isEmpty { stored.packIds = local.packIds }
        if let index = items.firstIndex(where: { $0.id == item.id }) {
            items[index] = stored
        } else {
            items.append(stored)
        }
        persist()
    }

    private func enqueue(_ operation: OutboxOperation, _ item: GearItem, context: ModelContext?) {
        outbox.enqueue(
            entityType: .gearItem, entityId: item.id, operation: operation,
            payload: OutboxService.encode(item.payload), context: context
        )
    }

    private func persist() {
        cache.save(items, owner: loadedOwner ?? AccountScope.currentOwnerId)
    }
}

/// Which entities of one type still have writes waiting in the outbox.
struct OutboxPending: Equatable {
    var upserts: Set<String> = []
    var deletes: Set<String> = []

    @MainActor
    static func ids(_ type: OutboxEntityType, context: ModelContext?) -> OutboxPending {
        guard let context else { return OutboxPending() }
        let raw = type.rawValue
        let descriptor = FetchDescriptor<PendingMutation>(
            predicate: #Predicate { $0.entityTypeRaw == raw && !$0.failed }
        )
        let rows = (try? context.fetch(descriptor)) ?? []
        var result = OutboxPending()
        for row in rows {
            if row.operation == .delete {
                result.deletes.insert(row.entityId)
            } else {
                result.upserts.insert(row.entityId)
            }
        }
        result.upserts.subtract(result.deletes)
        return result
    }

    /// Drops a queued delete that has not reached the server yet. Returns
    /// whether there was one.
    @MainActor
    static func cancelDelete(of entityId: String, context: ModelContext?, outbox: OutboxService) -> Bool {
        guard let context else { return false }
        let delete = OutboxOperation.delete.rawValue
        let descriptor = FetchDescriptor<PendingMutation>(
            predicate: #Predicate { $0.entityId == entityId && $0.operationRaw == delete && !$0.failed }
        )
        let rows = (try? context.fetch(descriptor)) ?? []
        guard !rows.isEmpty else { return false }
        for row in rows { context.delete(row) }
        try? context.save()
        outbox.refreshCounts(context)
        return true
    }
}
