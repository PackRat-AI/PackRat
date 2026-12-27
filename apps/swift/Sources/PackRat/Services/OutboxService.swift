import Foundation
import Observation
import OSLog
import SwiftData

private let logger = Logger(subsystem: "com.packrat.app", category: "outbox")

/// Drains queued offline writes to the server.
///
/// Writes made while offline (or that fail with a transport error) are recorded as
/// `PendingMutation` rows instead of being stranded on-device. This service replays
/// them in `createdAt` order — serially, so a create-then-update on the same entity
/// lands in the order the user made it — whenever connectivity returns or the app
/// comes to the foreground.
///
/// Retry policy: transport failures are retried up to `maxAttempts`. A 4xx from the
/// server is terminal — the payload is wrong, so retrying forever would never help;
/// the mutation is marked `failed` and left in the store for the UI to surface. A
/// 404 on delete, and a 409 on create, are treated as success: the server already
/// agrees with the local state.
@Observable
@MainActor
final class OutboxService {
    static let shared = OutboxService()

    /// Number of mutations still waiting to reach the server.
    private(set) var pendingCount: Int = 0
    /// Number of mutations that gave up and need user attention.
    private(set) var failedCount: Int = 0
    private(set) var isFlushing = false

    /// When a flush last landed at least one queued write on the server.
    ///
    /// Persisted in `UserDefaults` so it survives relaunch — a timestamp that
    /// resets to "never" on every cold start tells the user nothing. It is
    /// deliberately *not* a general "last contacted the server" marker: it only
    /// moves when a queued write actually drained, which is the fact a user
    /// checking on unsynced work needs.
    ///
    /// `nil` means no queued write has ever drained on this install — a fresh
    /// install and an install that has only ever written online both read as
    /// `nil`, so the UI must omit the row rather than claim "never synced".
    ///
    /// Backed by an observed stored property rather than reading `UserDefaults`
    /// on each access: a computed accessor would never invalidate the views
    /// reading it, so a completed sync would not refresh the UI. Hydrated from
    /// `defaults` at init; `recordSync` writes through to both.
    private(set) var lastSyncedAt: Date?

    static let lastSyncedAtKey = "outboxLastSyncedAt"
    private let defaults: UserDefaults

    /// Marks now as the moment a queued write last reached the server, in memory
    /// and on disk.
    private func recordSync(at date: Date = Date()) {
        lastSyncedAt = date
        defaults.set(date.timeIntervalSince1970, forKey: Self.lastSyncedAtKey)
    }

    /// Transport failures beyond this count mark the mutation `failed` rather than
    /// retrying indefinitely.
    static let maxAttempts = 5

    private let packService: PackService
    private let tripService: TripService
    private let templateService: PackTemplateService
    private let trailConditionsService: TrailConditionsService
    private let tripStatsService: TripStatsService
    private let gearService: any GearSyncing

    init(
        packService: PackService = .shared,
        tripService: TripService = .shared,
        templateService: PackTemplateService = .shared,
        trailConditionsService: TrailConditionsService = .shared,
        tripStatsService: TripStatsService = .shared,
        gearService: any GearSyncing = GearService.shared,
        defaults: UserDefaults = .standard
    ) {
        self.gearService = gearService
        self.defaults = defaults
        let storedSync = defaults.double(forKey: Self.lastSyncedAtKey)
        // Assigned directly rather than via `recordSync` so hydration doesn't
        // rewrite the value it just read.
        self.lastSyncedAt = storedSync > 0 ? Date(timeIntervalSince1970: storedSync) : nil
        self.packService = packService
        self.tripService = tripService
        self.templateService = templateService
        self.trailConditionsService = trailConditionsService
        self.tripStatsService = tripStatsService
    }

    // MARK: - Enqueue

    /// Records a write that could not reach the server.
    ///
    /// Collapses redundant work before inserting: a delete of a never-synced entity
    /// drops its queued create (and any updates) and never contacts the server, and
    /// consecutive updates to the same entity collapse to the latest payload.
    func enqueue(
        entityType: OutboxEntityType,
        entityId: String,
        operation: OutboxOperation,
        parentId: String? = nil,
        payload: Data? = nil,
        context: ModelContext?
    ) {
        guard let context else { return }

        // A create or update with no payload can never replay — `decode` would throw
        // `missingPayload` on flush and the write would be marked failed. That only
        // happens if `encode` failed, which is already logged; refuse the row here so
        // the queue never carries a mutation that is guaranteed to fail.
        if operation != .delete, payload == nil {
            logger.error(
                "Refusing to queue \(operation.rawValue, privacy: .public) for \(entityType.rawValue, privacy: .public) with no payload"
            )
            return
        }

        let existing = pendingMutations(for: entityId, context: context)

        switch operation {
        case .delete:
            // A create still queued means the server has never seen this entity —
            // create + delete cancel out entirely.
            if existing.contains(where: { $0.operation == .create }) {
                for mutation in existing { context.delete(mutation) }
                // The parent never reached the server, so its queued children can
                // never land either — their creates would replay against an id the
                // server has no record of and be marked terminal. Drop them with the
                // parent instead of surfacing failures for a pack the user deleted.
                for child in childMutations(of: entityId, context: context) {
                    context.delete(child)
                }
                saveAndRefresh(context)
                return
            }
            // Otherwise the delete supersedes any queued updates.
            for mutation in existing where mutation.operation == .update {
                context.delete(mutation)
            }

        case .update:
            // Fold into the queued create so the entity is created with its final
            // values in a single request.
            if let create = existing.first(where: { $0.operation == .create }) {
                create.payload = payload
                saveAndRefresh(context)
                return
            }
            // Collapse consecutive updates to the last one.
            for mutation in existing where mutation.operation == .update {
                context.delete(mutation)
            }

        case .create:
            break
        }

        context.insert(PendingMutation(
            entityType: entityType,
            entityId: entityId,
            operation: operation,
            parentId: parentId,
            payload: payload
        ))
        saveAndRefresh(context)
    }

    // MARK: - Flush

    /// Replays every queued write, oldest first. Safe to call repeatedly — it
    /// no-ops while a flush is already running or while offline.
    @discardableResult
    func flush(context: ModelContext?) async -> Bool {
        guard let context, !isFlushing else { return false }
        // Only a signed-in account with a live sign-in replays. While the sign-in
        // has expired the token is gone, so the queue waits instead of retrying.
        guard NetworkMonitor.shared.isConnected,
              KeychainService.shared.sessionToken != nil,
              let owner = AccountScope.currentOwnerId
        else {
            return false
        }

        isFlushing = true
        // `didSync` is captured by the defer so the timestamp is recorded even on
        // the early `break` when connectivity drops mid-drain: those writes did
        // reach the server, and the user should see that they did.
        var didSync = false
        defer {
            isFlushing = false
            if didSync { recordSync() }
            refreshCounts(context)
        }

        Self.repairStrandedItemCreates(owner: owner, in: context)
        let queued = Self.replayable(owner: owner, now: Date(), in: context)
        guard !queued.isEmpty else { return false }

        // Entity ids whose queued create has not landed this pass. A child sent before
        // its parent exists server-side gets a 404, which `classify` marks terminal —
        // so a transient parent failure would permanently fail the child.
        var blockedParents = Set<String>()

        drain: for mutation in queued {
            // Connectivity can drop mid-drain; stop and keep the rest queued.
            guard NetworkMonitor.shared.isConnected else { break drain }

            if Self.shouldDefer(mutation, blockedParents: blockedParents) {
                // Hold the child until the parent create succeeds. Match the parent's
                // schedule rather than charging the child an attempt for someone
                // else's failure.
                if let parent = queued.first(where: {
                    $0.entityId == mutation.parentId && $0.operation == .create
                }) {
                    mutation.nextAttemptAt = parent.nextAttemptAt
                }
                try? context.save()
                continue
            }

            let outcome = await apply(mutation)
            switch outcome {
            case .success:
                context.delete(mutation)
                didSync = true
            case .retry(let message, let chargesAttempt):
                mutation.lastError = message
                guard chargesAttempt else {
                    // The server rejected the sign-in, which says nothing about
                    // the write and would be the answer for every write behind it.
                    // Pause the whole queue, without spending an attempt or
                    // pushing back its schedule, so it drains as soon as the
                    // account signs back in.
                    try? context.save()
                    break drain
                }
                mutation.attemptCount += 1
                if mutation.attemptCount >= Self.maxAttempts {
                    mutation.failed = true
                }
                mutation.nextAttemptAt = Self.backoffDate(
                    attemptCount: mutation.attemptCount, from: Date()
                )
                if mutation.operation == .create { blockedParents.insert(mutation.entityId) }
            case .terminal(let message):
                mutation.attemptCount += 1
                mutation.lastError = message
                mutation.failed = true
                if mutation.operation == .create { blockedParents.insert(mutation.entityId) }
            }
            try? context.save()
        }
        return didSync
    }

    /// The queued writes `owner` may replay now, oldest first.
    ///
    /// Scoped to one account so a write queued by another account — or by a guest
    /// who has not handed their data over — can never upload into this one.
    static func replayable(owner: String, now: Date, in context: ModelContext) -> [PendingMutation] {
        let ownerId: String? = owner
        var descriptor = FetchDescriptor<PendingMutation>(
            predicate: #Predicate { !$0.failed && $0.nextAttemptAt <= now && $0.ownerUserId == ownerId }
        )
        descriptor.sortBy = [SortDescriptor(\.createdAt, order: .forward)]
        return (try? context.fetch(descriptor)) ?? []
    }

    /// Gives item creates that were rejected for a missing weight another go.
    ///
    /// Earlier builds queued a name-only item without a weight, which the API
    /// requires, so the server answered 400 and the write was marked failed for
    /// good. Replay now fills the default (see `CreatePackItemRequest`), so those
    /// writes can land: complete the payload and make them eligible again.
    @discardableResult
    static func repairStrandedItemCreates(owner: String?, in context: ModelContext) -> Int {
        let itemType = OutboxEntityType.packItem.rawValue
        let create = OutboxOperation.create.rawValue
        let failed = ((try? context.fetch(FetchDescriptor<PendingMutation>(
            predicate: #Predicate { $0.failed && $0.entityTypeRaw == itemType && $0.operationRaw == create }
        ))) ?? []).filter { $0.ownerUserId == owner }

        var repaired = 0
        for mutation in failed {
            guard let data = mutation.payload,
                  var payload = try? JSONDecoder().decode(PackItemMutationPayload.self, from: data),
                  payload.weight == nil || payload.weightUnit == nil
            else { continue }
            payload.weight = payload.weight ?? 0
            payload.weightUnit = payload.weightUnit ?? WeightUnit.g.rawValue
            mutation.payload = encode(payload)
            mutation.failed = false
            mutation.attemptCount = 0
            mutation.lastError = nil
            mutation.nextAttemptAt = .distantPast
            repaired += 1
        }
        if repaired > 0 {
            try? context.save()
            logger.info("Repaired \(repaired, privacy: .public) queued item creates missing a weight")
        }
        return repaired
    }

    /// Whether `mutation` must wait because the parent it belongs to has a queued
    /// create that hasn't reached the server in this pass.
    ///
    /// Sending a child first draws a 404, which `classify` marks terminal — so a
    /// transient parent failure would otherwise permanently fail the child.
    static func shouldDefer(_ mutation: PendingMutation, blockedParents: Set<String>) -> Bool {
        guard let parentId = mutation.parentId else { return false }
        return blockedParents.contains(parentId)
    }

    /// When a retried mutation becomes eligible again: roughly 2s, 4s, 8s, 16s, 32s.
    ///
    /// Keyed off `attemptCount`, so an auth retry (which doesn't spend an attempt)
    /// still waits its current tier instead of spinning on every foreground.
    ///
    /// Up to 25% jitter is added on top. Without it every write failed by the same
    /// outage becomes eligible at the same instant, and the next flush replays the
    /// whole queue in one burst against a server that was just struggling.
    static func backoffDate(attemptCount: Int, from date: Date) -> Date {
        let exponent = min(max(attemptCount, 1), maxAttempts)
        let base = pow(2.0, Double(exponent))
        return date.addingTimeInterval(base + Double.random(in: 0...(base * 0.25)))
    }

    /// Clears mutations that gave up, after the user has acknowledged them.
    func discardFailed(context: ModelContext?) {
        guard let context else { return }
        let owner = AccountScope.currentOwnerId
        let failed = AccountData.rows(PendingMutation.self, owner: owner, in: context).filter(\.failed)
        for mutation in failed { context.delete(mutation) }
        saveAndRefresh(context)
    }

    /// Recomputes `pendingCount` / `failedCount` from the store, counting only the
    /// current account's writes (or the guest's).
    func refreshCounts(_ context: ModelContext?) {
        guard let context else { return }
        let all = AccountData.rows(PendingMutation.self, owner: AccountScope.currentOwnerId, in: context)
        pendingCount = all.filter { !$0.failed }.count
        failedCount = all.filter(\.failed).count
    }

    // MARK: - Replay

    enum Outcome: Equatable {
        case success
        /// Transport-level failure — worth another attempt later. `chargesAttempt` is
        /// false when the failure says nothing about the write itself (an expired
        /// session), so it shouldn't consume the retry budget.
        case retry(String, chargesAttempt: Bool = true)
        /// Server rejected the payload; retrying can't fix it.
        case terminal(String)
    }

    private func apply(_ mutation: PendingMutation) async -> Outcome {
        guard let entityType = mutation.entityType, let operation = mutation.operation else {
            return .terminal("Unrecognised queued mutation")
        }
        do {
            switch (entityType, operation) {
            case (.pack, .create):
                let payload: PackMutationPayload = try decode(mutation.payload)
                _ = try await packService.createPack(
                    id: mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    category: payload.category,
                    isPublic: payload.isPublic
                )
            case (.pack, .update):
                let payload: PackMutationPayload = try decode(mutation.payload)
                _ = try await packService.updatePack(
                    mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    category: payload.category,
                    isPublic: payload.isPublic
                )
            case (.pack, .delete):
                try await packService.deletePack(mutation.entityId)

            case (.packItem, .create):
                let payload = try await uploadPendingItemPhoto(of: mutation)
                guard let packId = mutation.parentId else {
                    return .terminal("Queued pack item has no pack")
                }
                _ = try await packService.addItem(
                    to: packId,
                    id: mutation.entityId,
                    name: payload.name,
                    weight: payload.weight,
                    weightUnit: payload.weightUnit,
                    quantity: payload.quantity,
                    category: payload.category,
                    consumable: payload.consumable,
                    worn: payload.worn,
                    notes: payload.notes,
                    catalogItemId: payload.catalogItemId,
                    image: payload.image,
                    gearItemId: payload.gearItemId
                )
            case (.packItem, .update):
                let payload = try await uploadPendingItemPhoto(of: mutation)
                guard let packId = mutation.parentId else {
                    return .terminal("Queued pack item has no pack")
                }
                _ = try await packService.updateItem(
                    mutation.entityId,
                    in: packId,
                    name: payload.name,
                    weight: payload.weight,
                    weightUnit: payload.weightUnit,
                    quantity: payload.quantity,
                    category: payload.category,
                    consumable: payload.consumable,
                    worn: payload.worn,
                    notes: payload.notes,
                    image: payload.clearsImage == true
                        ? .remove
                        : payload.image.map(PackItemPhotoEdit.set) ?? .keep
                )
            case (.packItem, .delete):
                guard let packId = mutation.parentId else {
                    return .terminal("Queued pack item has no pack")
                }
                try await packService.deleteItem(mutation.entityId, from: packId)

            case (.trip, .create):
                let payload: TripMutationPayload = try decode(mutation.payload)
                _ = try await tripService.createTrip(
                    id: mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    startDate: payload.startDate?.toDate(),
                    endDate: payload.endDate?.toDate(),
                    location: payload.location,
                    notes: payload.notes,
                    packId: payload.packId,
                    checklist: payload.checklist,
                    log: payload.log,
                    excludedFromStats: payload.excludedFromStats ?? false,
                    trailId: payload.trailId,
                    trailName: payload.trailName,
                    activity: payload.activity
                )
            case (.trip, .update):
                let payload: TripMutationPayload = try decode(mutation.payload)
                _ = try await tripService.updateTrip(
                    mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    startDate: payload.startDate?.toDate(),
                    endDate: payload.endDate?.toDate(),
                    location: payload.location,
                    notes: payload.notes,
                    packId: payload.packId,
                    checklist: payload.checklist,
                    status: payload.status,
                    startedAt: payload.startedAt,
                    completedAt: payload.completedAt,
                    plannedRoute: payload.plannedRoute,
                    log: payload.log,
                    excludedFromStats: payload.excludedFromStats ?? false,
                    weatherAlerts: payload.weatherAlerts ?? true,
                    trailId: payload.trailId,
                    trailName: payload.trailName,
                    activity: payload.carriesActivity == true ? .some(payload.activity) : .none
                )
            case (.trip, .delete):
                try await tripService.deleteTrip(mutation.entityId)

            case (.packTemplate, .create):
                let payload: PackTemplateMutationPayload = try decode(mutation.payload)
                _ = try await templateService.createTemplate(
                    id: mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    category: payload.category
                )
            case (.packTemplate, .update):
                let payload: PackTemplateMutationPayload = try decode(mutation.payload)
                _ = try await templateService.updateTemplate(
                    mutation.entityId,
                    name: payload.name,
                    description: payload.description,
                    category: payload.category
                )
            case (.packTemplate, .delete):
                try await templateService.deleteTemplate(mutation.entityId)

            case (.packTemplateItem, .create):
                let payload: PackTemplateItemMutationPayload = try decode(mutation.payload)
                guard let templateId = mutation.parentId else {
                    return .terminal("Queued template item has no template")
                }
                _ = try await templateService.addItem(
                    toTemplate: templateId,
                    id: mutation.entityId,
                    name: payload.name,
                    weight: payload.weight ?? 0,
                    weightUnit: payload.weightUnit ?? WeightUnit.g.rawValue,
                    quantity: payload.quantity,
                    category: payload.category,
                    consumable: payload.consumable,
                    worn: payload.worn,
                    notes: payload.notes
                )
            case (.packTemplateItem, .update):
                let payload: PackTemplateItemMutationPayload = try decode(mutation.payload)
                _ = try await templateService.updateItem(
                    mutation.entityId,
                    name: payload.name,
                    weight: payload.weight ?? 0,
                    weightUnit: payload.weightUnit ?? WeightUnit.g.rawValue,
                    quantity: payload.quantity,
                    category: payload.category,
                    consumable: payload.consumable,
                    worn: payload.worn,
                    notes: payload.notes
                )
            case (.packTemplateItem, .delete):
                try await templateService.deleteItem(mutation.entityId)

            case (.trailConditionReport, .create):
                let payload = try await uploadPendingPhotos(of: mutation)
                _ = try await trailConditionsService.createReport(
                    id: mutation.entityId,
                    trailId: payload.trailId,
                    trailName: payload.trailName,
                    trailRegion: payload.trailRegion,
                    latitude: payload.latitude,
                    longitude: payload.longitude,
                    surface: payload.surface,
                    overallCondition: payload.overallCondition,
                    hazards: payload.hazards ?? [],
                    notes: payload.notes,
                    // Uploaded keys only: a report migrated from the Expo app
                    // can still name photos by their path on that device.
                    photos: (payload.photos ?? []).filter { !$0.hasPrefix("file:") },
                    tripId: payload.tripId,
                    writtenAt: mutation.createdAt
                )
                PendingReportPhotos.remove(reportId: mutation.entityId)
            case (.trailConditionReport, .delete):
                try await trailConditionsService.deleteReport(mutation.entityId)
                PendingReportPhotos.remove(reportId: mutation.entityId)
            case (.trailConditionReport, .update):
                // No update endpoint exists on the Swift client, and nothing enqueues
                // one — reports are create-or-delete here. Dropping rather than
                // retrying forever: a retry could never succeed.
                return .terminal("Trail condition reports cannot be updated")

            case (.tripGoal, .create):
                let payload: TripGoalRequest = try decode(mutation.payload)
                _ = try await tripStatsService.createGoal(payload)
            case (.tripGoal, .update):
                let payload: TripGoalRequest = try decode(mutation.payload)
                _ = try await tripStatsService.updateGoal(mutation.entityId, payload)
            case (.tripGoal, .delete):
                try await tripStatsService.deleteGoal(mutation.entityId)

            case (.tripStatsSettings, .update), (.tripStatsSettings, .create):
                let payload: TripStatsSettings = try decode(mutation.payload)
                _ = try await tripStatsService.saveSettings(payload)
            case (.tripStatsSettings, .delete):
                return .terminal("Trip stats settings cannot be deleted")

            case (.tripStatsEntry, .create):
                let payload: TripStatsEntryRequest = try decode(mutation.payload)
                _ = try await tripStatsService.createEntry(payload)
            case (.tripStatsEntry, .update):
                let payload: TripStatsEntryRequest = try decode(mutation.payload)
                _ = try await tripStatsService.updateEntry(mutation.entityId, payload)
            case (.tripStatsEntry, .delete):
                try await tripStatsService.deleteEntry(mutation.entityId)

            case (.gearItem, .create):
                let payload: GearItemPayload = try decode(mutation.payload)
                _ = try await gearService.createGear(id: mutation.entityId, fields: payload)
            case (.gearItem, .update):
                // Full-record, and falls back to a create: a restore (Undo)
                // queued after a delete whose create never reached the server.
                let payload: GearItemPayload = try decode(mutation.payload)
                _ = try await gearService.upsertGear(id: mutation.entityId, fields: payload)
            case (.gearItem, .delete):
                try await gearService.deleteGear(id: mutation.entityId)

            case (.shoppingListItem, .create):
                // A purchase queued before the create landed folds into the
                // create's payload; the create route can't carry it, so it
                // follows as an update.
                let payload: ShoppingListItemPayload = try decode(mutation.payload)
                _ = try await gearService.createShoppingThenApply(id: mutation.entityId, fields: payload)
            case (.shoppingListItem, .update):
                let payload: ShoppingListItemPayload = try decode(mutation.payload)
                _ = try await gearService.upsertShopping(id: mutation.entityId, fields: payload)
            case (.shoppingListItem, .delete):
                try await gearService.deleteShopping(id: mutation.entityId)
            }
            return .success
        } catch {
            return classify(error, operation: operation)
        }
    }

    /// Uploads a queued report's photos that are still on the device, writing
    /// each key back into the queued payload as it lands so a retry only sends
    /// the rest. A photo whose file is gone is dropped rather than failing the
    /// whole report.
    private func uploadPendingPhotos(of mutation: PendingMutation) async throws -> TrailConditionReportMutationPayload {
        var payload: TrailConditionReportMutationPayload = try decode(mutation.payload)
        guard let photos = payload.photos, photos.contains(where: PendingReportPhotos.isPending) else {
            return payload
        }
        var sent: [String] = []
        for entry in photos {
            guard PendingReportPhotos.isPending(entry) else {
                sent.append(entry)
                continue
            }
            guard let jpeg = PendingReportPhotos.data(for: entry) else { continue }
            guard let ownerId = payload.photoOwnerId else {
                throw PackRatError.httpError(statusCode: 400, message: "Queued photos have no owner")
            }
            // The presign route requires keys to start with `{userId}-`.
            let key = try await UploadService.shared.upload(
                data: jpeg,
                fileName: "\(ownerId)-\(UUID().uuidString).jpg",
                mimeType: "image/jpeg"
            )
            sent.append(key)
            var progress = payload
            progress.photos = sent + photos.drop(while: { $0 != entry }).dropFirst()
            mutation.payload = Self.encode(progress)
        }
        payload.photos = sent
        mutation.payload = Self.encode(payload)
        return payload
    }

    /// Uploads a queued item's photo if it is still on the device and writes the
    /// uploaded name back into the queued payload, so a retry does not upload it
    /// again. A photo whose file is gone is dropped from the write.
    private func uploadPendingItemPhoto(of mutation: PendingMutation) async throws -> PackItemMutationPayload {
        var payload: PackItemMutationPayload = try decode(mutation.payload)
        guard PendingItemPhotos.isPending(payload.image) else { return payload }
        payload.image = try await PackItemPhotoUpload.resolve(
            payload.image, ownerId: payload.photoOwnerId ?? mutation.ownerUserId,
            asURL: payload.photoAsURL == true
        )
        mutation.payload = Self.encode(payload)
        return payload
    }

    /// Decides whether a replay failure is worth retrying.
    func classify(_ error: Error, operation: OutboxOperation) -> Outcome {
        switch error {
        case PackRatError.httpError(let statusCode, let message):
            // The server already agrees with our intent.
            if operation == .delete, statusCode == 404 { return .success }
            if operation == .create, statusCode == 409 { return .success }
            // 401 can arrive as a raw status rather than `.unauthorized` when the body
            // carries a message. Either way it's a session problem, not a bad payload.
            if statusCode == 401 {
                return .retry(message ?? "Sign-in required to sync", chargesAttempt: false)
            }
            // Rate limiting and request timeout are transient despite being 4xx —
            // the payload is fine, the server just wants us to come back later.
            if statusCode == 429 || statusCode == 408 {
                return .retry(message ?? "Server is busy (\(statusCode))")
            }
            // Any other 4xx means the request itself is wrong — retrying can't fix it.
            if (400...499).contains(statusCode) {
                return .terminal(message ?? "Server rejected the change (\(statusCode))")
            }
            // 5xx is transient.
            return .retry(message ?? "Server error (\(statusCode))")
        case PackRatError.notFound:
            return operation == .delete ? .success : .terminal("The item no longer exists on the server")
        case PackRatError.unauthorized:
            // Keep queued: the write should survive a re-auth, and waiting on the user
            // to sign back in must not spend the retry budget.
            return .retry("Sign-in required to sync", chargesAttempt: false)
        case PackRatError.decodingError:
            return .terminal("Could not read the server response")
        default:
            return .retry(error.localizedDescription)
        }
    }

    private func decode<T: Decodable>(_ data: Data?) throws -> T {
        guard let data else { throw PackRatError.decodingError(OutboxError.missingPayload) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Queued mutations belonging to `parentId` — pack items under their pack.
    private func childMutations(of parentId: String, context: ModelContext) -> [PendingMutation] {
        let descriptor = FetchDescriptor<PendingMutation>(
            predicate: #Predicate { $0.parentId == parentId && !$0.failed }
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    private func pendingMutations(for entityId: String, context: ModelContext) -> [PendingMutation] {
        var descriptor = FetchDescriptor<PendingMutation>(
            predicate: #Predicate { $0.entityId == entityId && !$0.failed }
        )
        descriptor.sortBy = [SortDescriptor(\.createdAt, order: .forward)]
        return (try? context.fetch(descriptor)) ?? []
    }

    private func saveAndRefresh(_ context: ModelContext) {
        try? context.save()
        refreshCounts(context)
    }
}

enum OutboxError: Error {
    case missingPayload
}

extension OutboxService {
    /// Convenience for encoding a payload at the call site.
    ///
    /// The payload types are plain `Codable` structs, so this should never fail. If it
    /// somehow does, log it rather than returning a silent `nil` — `enqueue` refuses a
    /// payload-less create/update, so a swallowed error here would otherwise drop the
    /// user's write with nothing to diagnose.
    static func encode<T: Encodable>(_ value: T) -> Data? {
        do {
            return try JSONEncoder().encode(value)
        } catch {
            logger.error(
                "Failed to encode outbox payload for \(String(describing: T.self), privacy: .public): \(error.localizedDescription, privacy: .public)"
            )
            return nil
        }
    }
}
