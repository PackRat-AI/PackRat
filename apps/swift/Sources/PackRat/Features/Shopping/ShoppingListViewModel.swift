import Foundation
import Observation
import Sentry
import SwiftData

/// The Shopping List, synced through `/api/shopping-list`, with the same
/// local-first, outbox-backed writes as Gear Inventory.
@Observable
@MainActor
final class ShoppingListViewModel {
    private(set) var items: [ShoppingListItem] = []
    private(set) var isLoading = false
    private(set) var hasLoaded = false
    var error: String?

    private let service: any GearSyncing
    private let outbox: OutboxService
    private let cache: RecordCache<ShoppingListItem>
    private var loadedOwner: String?
    private let lane = SyncLane()

    init(service: (any GearSyncing)? = nil, outbox: OutboxService? = nil,
         cache: RecordCache<ShoppingListItem> = RecordCache(name: "shopping-list")) {
        self.service = service ?? GearService.shared
        self.outbox = outbox ?? .shared
        self.cache = cache
    }

    private var canReachServer: Bool {
        NetworkMonitor.shared.isConnected && KeychainService.shared.sessionToken != nil
    }

    func item(withId id: String) -> ShoppingListItem? { items.first { $0.id == id } }

    func existing(catalogItemId: Int) -> ShoppingListItem? {
        ShoppingListLogic.existing(catalogItemId: catalogItemId, in: items)
    }

    // MARK: Loading

    func load(context: ModelContext? = nil) async {
        let owner = AccountScope.currentOwnerId
        if loadedOwner != owner {
            loadedOwner = owner
            items = cache.load(owner: owner) ?? []
            hasLoaded = !items.isEmpty
        }
        await migrateDeviceItems(context: context)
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
            let fresh = try await service.listShopping()
            let pending = OutboxPending.ids(.shoppingListItem, context: context)
            var result = fresh.filter { !$0.deleted && !pending.deletes.contains($0.id) }
            let serverIds = Set(fresh.map(\.id))
            for item in items where !serverIds.contains(item.id) && pending.upserts.contains(item.id) {
                result.append(item)
            }
            for (index, item) in result.enumerated() where pending.upserts.contains(item.id) {
                if let mine = items.first(where: { $0.id == item.id }) { result[index] = mine }
            }
            items = result
            error = nil
            persist()
        } catch {
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "shoppingList", key: "feature")
                scope.setTag(value: "load", key: "action")
            }
            if items.isEmpty { self.error = error.localizedDescription }
        }
    }

    /// Moves entries from the old device-only list onto the account, once.
    /// Checked-off entries are history rather than gear to buy, and marking
    /// them purchased again would add them to Gear Inventory, so only the
    /// unbought ones carry over.
    private func migrateDeviceItems(context: ModelContext?) async {
        guard let context, AccountScope.currentOwnerId != nil else { return }
        let rows = (try? context.fetch(FetchDescriptor<ShoppingItem>())) ?? []
        guard !rows.isEmpty else { return }
        let carried = rows.filter { !$0.isPurchased }.map { row in
            ShoppingListItem(
                id: row.id.lowercased(),
                name: row.name,
                category: row.category,
                estimatedPrice: row.estimatedPrice,
                notes: row.notes,
                createdAt: row.addedAt.iso8601String()
            )
        }
        for row in rows { context.delete(row) }
        try? context.save()
        for item in carried where !items.contains(where: { $0.id == item.id }) {
            await add(item, context: context)
        }
    }

    // MARK: Writing

    @discardableResult
    func add(_ item: ShoppingListItem, context: ModelContext? = nil) async -> ShoppingListItem {
        items.append(item)
        persist()
        lane.run { [self] in
            guard canReachServer else { return enqueue(.create, item.payload, id: item.id, context: context) }
            do {
                let saved = try await service.createShopping(id: item.id, fields: item.payload)
                if self.item(withId: item.id)?.updatedAt == item.updatedAt { replace(saved) }
            } catch {
                enqueue(.create, item.payload, id: item.id, context: context)
            }
        }
        return item
    }

    func update(_ item: ShoppingListItem, context: ModelContext? = nil) async {
        var local = item
        local.updatedAt = Date.iso8601Now()
        replace(local)
        send(local, context: context)
    }

    /// Ticks an item off. The server adds it to Gear Inventory under the
    /// client-minted id, which the inventory shows straight away.
    func purchase(_ item: ShoppingListItem, gear: GearInventoryViewModel, context: ModelContext? = nil) async {
        guard !item.isPurchased else { return }
        var local = item
        let now = Date.iso8601Now()
        let gearId = UUID().uuidString.lowercased()
        local.purchasedAt = now
        local.gearItemId = gearId
        gear.insertLocal(item.purchasedGear(id: gearId, at: now))
        await update(local, context: context)
    }

    /// Unticks an item: back on the list, and out of Gear Inventory again.
    func unpurchase(_ item: ShoppingListItem, gear: GearInventoryViewModel, context: ModelContext? = nil) async {
        guard item.isPurchased else { return }
        if let gearId = item.gearItemId { gear.removeLocal(id: gearId) }
        var local = item
        local.purchasedAt = nil
        local.gearItemId = nil
        await update(local, context: context)
    }

    @discardableResult
    func delete(ids: Set<String>, context: ModelContext? = nil) async -> [ShoppingListItem] {
        let removed = items.filter { ids.contains($0.id) }
        items.removeAll { ids.contains($0.id) }
        persist()
        lane.run { [self] in
            for item in removed {
                if canReachServer {
                    do {
                        try await service.deleteShopping(id: item.id)
                        continue
                    } catch {}
                }
                outbox.enqueue(entityType: .shoppingListItem, entityId: item.id, operation: .delete, context: context)
            }
        }
        return removed
    }

    /// Clears the Purchased section. The gear those purchases added stays.
    @discardableResult
    func clearPurchased(context: ModelContext? = nil) async -> [ShoppingListItem] {
        await delete(ids: Set(items.filter(\.isPurchased).map(\.id)), context: context)
    }

    func restore(_ removed: [ShoppingListItem], context: ModelContext? = nil) async {
        for item in removed where !items.contains(where: { $0.id == item.id }) {
            items.append(item)
        }
        persist()
        lane.run { [self] in
            for item in removed {
                if OutboxPending.cancelDelete(of: item.id, context: context, outbox: outbox) { continue }
                var payload = item.payload
                payload.deleted = false
                if canReachServer {
                    do {
                        _ = try await service.upsertShopping(id: item.id, fields: payload)
                        continue
                    } catch {}
                }
                enqueue(.update, payload, id: item.id, context: context)
            }
        }
    }

    // MARK: Helpers

    private func send(_ item: ShoppingListItem, context: ModelContext?) {
        lane.run { [self] in
            guard canReachServer else { return enqueue(.update, item.payload, id: item.id, context: context) }
            do {
                let saved = try await service.updateShopping(id: item.id, fields: item.payload)
                // A newer change made while this one was in flight wins.
                if self.item(withId: item.id)?.updatedAt == item.updatedAt { replace(saved) }
            } catch {
                enqueue(.update, item.payload, id: item.id, context: context)
            }
        }
    }

    private func replace(_ item: ShoppingListItem) {
        if let index = items.firstIndex(where: { $0.id == item.id }) {
            items[index] = item
        } else {
            items.append(item)
        }
        persist()
    }

    private func enqueue(_ operation: OutboxOperation, _ payload: ShoppingListItemPayload, id: String, context: ModelContext?) {
        outbox.enqueue(
            entityType: .shoppingListItem, entityId: id, operation: operation,
            payload: OutboxService.encode(payload), context: context
        )
    }

    private func persist() {
        cache.save(items, owner: loadedOwner ?? AccountScope.currentOwnerId)
    }
}
