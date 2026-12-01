import Foundation
import SwiftData

/// Whose local data the app is showing and syncing right now.
///
/// Every account-owned SwiftData row (`PendingMutation`, `CachedPack`,
/// `CachedTrip`, `CachedTripGoal`, `CachedTripStatsEntry`) carries an
/// `ownerUserId`. `nil` means guest data. Rows whose owner is not the current
/// scope stay on the device untouched: they are hidden from the UI and never
/// replayed, so one account's unsynced writes can never upload into another.
/// They come back when their owner signs in again.
///
/// Backed by `UserDefaults` rather than `AuthManager` so models, the outbox and
/// background refresh (which can run before any view exists) all read the same
/// answer from any thread.
enum AccountScope {
    static let ownerDefaultsKey = "account_scope_owner_id"

    /// The signed-in account's id — including while its sign-in has expired —
    /// or `nil` for a guest or a signed-out device.
    static var currentOwnerId: String? {
        get { UserDefaults.standard.string(forKey: ownerDefaultsKey) }
        set {
            if let newValue {
                UserDefaults.standard.set(newValue, forKey: ownerDefaultsKey)
            } else {
                UserDefaults.standard.removeObject(forKey: ownerDefaultsKey)
            }
        }
    }
}

/// Rows that belong to one account (or to the guest, when `nil`).
protocol AccountOwned: PersistentModel {
    var ownerUserId: String? { get set }
}

extension PendingMutation: AccountOwned {}
extension CachedPack: AccountOwned {}
extension CachedTrip: AccountOwned {}
extension CachedTripGoal: AccountOwned {}
extension CachedTripStatsEntry: AccountOwned {}

/// The ownership rules for on-device data, kept apart from `AuthManager` so they
/// can be tested against an in-memory store.
@MainActor
enum AccountData {
    static let legacyMigrationKey = "account_ownership_migrated"

    /// Hands every guest row to `owner`. Used when a guest's work goes into a
    /// new account, or when they choose to add it to an existing one.
    static func claimGuestData(for owner: String, in context: ModelContext) throws {
        try reassign(from: nil, to: owner, in: context)
    }

    /// One-time adoption of rows written before ownership existed.
    ///
    /// Earlier builds purged the cache on every sign-out, so unowned rows on a
    /// device with a signed-in account are that account's. On a guest or
    /// signed-out device they stay unowned, which is guest data.
    static func adoptLegacyRowsIfNeeded(
        owner: String?,
        in context: ModelContext,
        defaults: UserDefaults = .standard
    ) {
        guard !defaults.bool(forKey: legacyMigrationKey) else { return }
        do {
            if let owner {
                try reassign(from: nil, to: owner, in: context)
            }
            defaults.set(true, forKey: legacyMigrationKey)
        } catch {
            // Flag left unset so the next launch tries again.
            AuthTelemetry.capture(error, action: "adoptLegacyRows")
        }
    }

    /// Deletes one owner's cached content and, when asked, their queued writes.
    /// Other owners' rows are never touched.
    static func purge(owner: String?, includingOutbox: Bool, in context: ModelContext) throws {
        try delete(CachedPack.self, owner: owner, in: context)
        try delete(CachedTrip.self, owner: owner, in: context)
        try delete(CachedTripGoal.self, owner: owner, in: context)
        try delete(CachedTripStatsEntry.self, owner: owner, in: context)
        if includingOutbox {
            try delete(PendingMutation.self, owner: owner, in: context)
        }
        try context.save()
    }

    /// Guest packs, trips and queued writes on this device.
    static func guestItemCount(in context: ModelContext) -> Int {
        count(PendingMutation.self, owner: nil, in: context)
            + count(CachedPack.self, owner: nil, in: context)
            + count(CachedTrip.self, owner: nil, in: context)
    }

    /// Unsynced writes that belong to `owner`.
    static func pendingWriteCount(owner: String?, in context: ModelContext) -> Int {
        rows(PendingMutation.self, owner: owner, in: context).filter { !$0.failed }.count
    }

    // MARK: - Helpers

    static func rows<T: AccountOwned>(_ type: T.Type, owner: String?, in context: ModelContext) -> [T] {
        // Filtered in memory: SwiftData cannot build a predicate over a
        // protocol requirement, and these tables hold at most a few hundred rows.
        ((try? context.fetch(FetchDescriptor<T>())) ?? []).filter { $0.ownerUserId == owner }
    }

    private static func count<T: AccountOwned>(_ type: T.Type, owner: String?, in context: ModelContext) -> Int {
        rows(type, owner: owner, in: context).count
    }

    private static func delete<T: AccountOwned>(_ type: T.Type, owner: String?, in context: ModelContext) throws {
        for row in rows(type, owner: owner, in: context) { context.delete(row) }
    }

    private static func reassign(from old: String?, to new: String, in context: ModelContext) throws {
        func move<T: AccountOwned>(_ type: T.Type) {
            for row in rows(type, owner: old, in: context) { row.ownerUserId = new }
        }
        move(PendingMutation.self)
        move(CachedPack.self)
        move(CachedTrip.self)
        move(CachedTripGoal.self)
        move(CachedTripStatsEntry.self)
        try context.save()
    }
}
