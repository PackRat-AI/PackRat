import Foundation
import Observation
import SwiftData

@Observable
@MainActor
final class TripsViewModel {
    var trips: [Trip] = []
    var isLoading = false
    var isCacheLoaded = false
    var error: String?
    var searchText = ""

    private let service: TripService
    private let outbox: OutboxService
    /// Per trip: the latest write, which the next one waits for, and a count
    /// that tells a response whether a newer edit has replaced it.
    @ObservationIgnored private var writeChains: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var writeVersions: [String: Int] = [:]

    // See `PacksViewModel.init`: an isolated singleton cannot be a default
    // argument under the Swift 6 language mode, so resolve it in the body.
    init(service: TripService = .shared, outbox: OutboxService? = nil) {
        self.service = service
        self.outbox = outbox ?? .shared
    }

    var currentPage = 1
    var hasMore = true
    private let pageSize = 30
    private var canUseRemotePersonalStore: Bool {
        NetworkMonitor.shared.isConnected && KeychainService.shared.sessionToken != nil
    }

    var filteredTrips: [Trip] {
        guard !searchText.isEmpty else { return trips }
        return trips.filter {
            $0.name.localizedCaseInsensitiveContains(searchText)
            || ($0.description?.localizedCaseInsensitiveContains(searchText) ?? false)
            || ($0.location?.name?.localizedCaseInsensitiveContains(searchText) ?? false)
        }
    }

    /// Soonest first; a trip in progress stays upcoming until its end date passes.
    var upcomingTrips: [Trip] { TripTiming.split(trips, now: Date()).upcoming }

    /// Most recent first.
    var pastTrips: [Trip] { TripTiming.split(trips, now: Date()).past }

    func load(context: ModelContext? = nil) async {
        if VisualSampleData.isEnabled && !trips.isEmpty {
            isLoading = false
            error = nil
            return
        }
        if VisualSampleData.isScreenshotCapture {
            isLoading = false
            error = nil
            isCacheLoaded = true
            hasMore = false
            return
        }

        if let context, !isCacheLoaded {
            // Clear rows from the retired `local-` id scheme before reading the cache,
            // so they never reach the UI or the outbox.
            LegacyLocalIDMigration.runIfNeeded(context: context)
            let owner = AccountScope.currentOwnerId
            let cached = (try? context.fetch(FetchDescriptor<CachedTrip>(
                predicate: #Predicate { $0.ownerUserId == owner },
                sortBy: [SortDescriptor(\.cachedAt, order: .reverse)]
            ))) ?? []
            let cachedTrips = cached.compactMap { $0.toTrip() }.activeTrips
            if !cachedTrips.isEmpty {
                trips = cachedTrips
            }
            isCacheLoaded = true
        }

        isLoading = trips.isEmpty
        error = nil
        defer { isLoading = false }

        guard canUseRemotePersonalStore else {
            if trips.isEmpty { isCacheLoaded = true }
            return
        }

        do {
            let fresh = try await service.listTrips(page: 1, limit: pageSize)
            let active = fresh.activeTrips
            trips = active
            currentPage = 1
            // Page-size comparison stays on the raw response — see PacksViewModel.
            hasMore = fresh.count == pageSize
            if let context {
                writeCacheTrips(active, context: context)
            }
        } catch {
            if trips.isEmpty {
                // Keep the personal store local-first: an unavailable refresh
                // should not replace an otherwise usable empty local library
                // with a blocking connection error.
                isCacheLoaded = true
            } else {
                self.error = error.localizedDescription
            }
        }
    }

    func loadMore() async {
        guard hasMore, !isLoading, canUseRemotePersonalStore else { return }
        let nextPage = currentPage + 1
        isLoading = true
        defer { isLoading = false }
        do {
            let more = try await service.listTrips(page: nextPage, limit: pageSize)
            // Dedupe by id: `load()` can reassign `trips` while this page is in
            // flight, and appending blindly then showed the same trip twice —
            // duplicate ids also collide in `ForEach` identity, so the duplicates
            // were visible rather than harmless.
            let known = Set(trips.map(\.id))
            trips.append(contentsOf: more.activeTrips.filter { !known.contains($0.id) })
            currentPage = nextPage
            hasMore = more.count == pageSize
        } catch { }
    }

    /// Clears every trace of the signed-in user's trips, including the on-disk
    /// cache. Without this, signing in as a different user briefly showed the
    /// previous user's trips from SwiftData, and a re-sign-in as the same user
    /// kept stale pagination state.
    func reset(context: ModelContext? = nil) {
        trips = []
        isLoading = false
        isCacheLoaded = false
        error = nil
        searchText = ""
        currentPage = 1
        hasMore = true

        if let context {
            // Only this account's rows; another account's stay dormant.
            for row in AccountData.rows(CachedTrip.self, owner: AccountScope.currentOwnerId, in: context) {
                context.delete(row)
            }
            try? context.save()
        }
    }

    private func writeCacheTrips(_ freshTrips: [Trip], context: ModelContext) {
        let existing = AccountData.rows(CachedTrip.self, owner: AccountScope.currentOwnerId, in: context)
        let existingMap = Dictionary(uniqueKeysWithValues: existing.map { ($0.id, $0) })
        for trip in freshTrips {
            if let cached = existingMap[trip.id] {
                cached.name = trip.name
                cached.startDate = trip.startDate
                cached.jsonData = try? JSONEncoder().encode(trip)
                cached.cachedAt = Date()
            } else {
                context.insert(CachedTrip(from: trip))
            }
        }
        let freshIds = Set(freshTrips.map(\.id))
        for cached in existing where !freshIds.contains(cached.id) {
            context.delete(cached)
        }
        try? context.save()
    }

    /// Never throws: an unreachable server queues the create for replay instead of
    /// failing at the call site. Surfaced failures come from `OutboxService.failedCount`.
    func createTrip(name: String, description: String?, startDate: Date?, endDate: Date?,
                    location: TripLocationBody?, notes: String?, packId: String?,
                    trail: (id: String, name: String)? = nil,
                    activity: TripActivity? = nil,
                    context: ModelContext? = nil) async {
        var localTrip = makeLocalTrip(
            name: name, description: description, startDate: startDate, endDate: endDate,
            location: location, notes: notes, packId: packId
        )
        localTrip.trailId = trail?.id
        localTrip.trailName = trail?.name
        localTrip.activity = activity?.rawValue
        var payload = TripMutationPayload(
            name: name,
            description: description,
            startDate: startDate?.iso8601String(),
            endDate: endDate?.iso8601String(),
            latitude: location?.latitude,
            longitude: location?.longitude,
            locationName: location?.name,
            notes: notes,
            packId: packId
        )
        payload.trailId = trail?.id
        payload.trailName = trail?.name
        payload.activity = activity?.rawValue
        func queueCreate() {
            outbox.enqueue(
                entityType: .trip,
                entityId: localTrip.id,
                operation: .create,
                payload: OutboxService.encode(payload),
                context: context
            )
        }

        let trip: Trip
        if canUseRemotePersonalStore {
            do {
                // Send the local id so a retry can't create a duplicate record.
                trip = try await service.createTrip(
                    id: localTrip.id,
                    name: name, description: description, startDate: startDate, endDate: endDate,
                    location: location, notes: notes, packId: packId,
                    trailId: trail?.id, trailName: trail?.name,
                    activity: activity?.rawValue
                )
            } catch {
                trip = localTrip
                queueCreate()
            }
        } else {
            trip = localTrip
            queueCreate()
        }
        trips.insert(trip, at: 0)
        upsertCachedTrip(trip, context: context)
    }

    func updateTrip(_ tripId: String, name: String, description: String?, startDate: Date?,
                    endDate: Date?, location: TripLocationBody?, notes: String?, packId: String?,
                    trail: (id: String, name: String)?,
                    activity: TripActivity?,
                    context: ModelContext? = nil) async throws {
        guard let existing = trips.first(where: { $0.id == tripId }) else { return }
        var localUpdated = rebuildTrip(
            existing,
            name: name,
            description: description,
            startDate: startDate?.iso8601String(),
            endDate: endDate?.iso8601String(),
            location: location.map { TripLocation(latitude: $0.latitude, longitude: $0.longitude, name: $0.name) },
            notes: notes,
            packId: packId,
            checklist: existing.checklist,
            updatedAt: Date.iso8601Now()
        )
        localUpdated.trailId = trail?.id
        localUpdated.trailName = trail?.name
        localUpdated.activity = activity?.rawValue
        await pushUpdate(localUpdated, context: context)
    }

    /// Saves what happened on a finished trip. `nil` clears the log.
    func saveLog(_ log: TripLog?, for tripId: String, context: ModelContext? = nil) async {
        guard var trip = trips.first(where: { $0.id == tripId }) else { return }
        trip.log = log.flatMap { $0.isEmpty ? nil : $0 }
        await pushUpdate(trip, context: context)
    }

    func setExcludedFromStats(_ excluded: Bool, for tripId: String, context: ModelContext? = nil) async {
        guard var trip = trips.first(where: { $0.id == tripId }) else { return }
        trip.excludedFromStats = excluded
        await pushUpdate(trip, context: context)
    }

    func setWeatherAlerts(_ on: Bool, for tripId: String, context: ModelContext? = nil) async {
        guard var trip = trips.first(where: { $0.id == tripId }) else { return }
        trip.weatherAlerts = on
        await pushUpdate(trip, context: context)
    }

    /// Optimistic update of the whole trip. Every write sends the full record,
    /// log included, so a queued edit folds into a queued create without
    /// losing fields, and the server copy always matches the local one.
    private func pushUpdate(_ localUpdated: Trip, context: ModelContext?) async {
        let tripId = localUpdated.id
        let startDate = localUpdated.startDate?.toDate()
        let endDate = localUpdated.endDate?.toDate()
        let location = localUpdated.location.map {
            TripLocationBody(latitude: $0.latitude, longitude: $0.longitude, name: $0.name)
        }
        var payload = TripMutationPayload(
            name: localUpdated.name,
            description: localUpdated.description,
            startDate: localUpdated.startDate,
            endDate: localUpdated.endDate,
            latitude: location?.latitude,
            longitude: location?.longitude,
            locationName: location?.name,
            notes: localUpdated.notes,
            packId: localUpdated.packId,
            checklist: localUpdated.checklist,
            log: localUpdated.log,
            excludedFromStats: localUpdated.excludedFromStats
        )
        // Updates collapse to the latest payload, so each carries the lifecycle
        // and route or a later edit would undo Start Trip on replay.
        payload.carryLifecycle(of: localUpdated)
        payload.trailId = localUpdated.trailId
        payload.trailName = localUpdated.trailName
        payload.activity = localUpdated.activity
        func queueUpdate() {
            outbox.enqueue(
                entityType: .trip,
                entityId: tripId,
                operation: .update,
                payload: OutboxService.encode(payload),
                context: context
            )
        }

        // Shown and cached before the request, so a second quick edit (another
        // waypoint, say) builds on this one rather than on the record before it.
        if let idx = trips.firstIndex(where: { $0.id == tripId }) {
            trips[idx] = localUpdated
        }
        upsertCachedTrip(localUpdated, context: context)
        let version = (writeVersions[tripId] ?? 0) + 1
        writeVersions[tripId] = version

        // One request per trip at a time, in order, so an older full record
        // can't reach the server after a newer one.
        let previous = writeChains[tripId]
        let write = Task { @MainActor in
            await previous?.value
            let updated: Trip
            if canUseRemotePersonalStore {
                do {
                    updated = try await service.updateTrip(
                        tripId, name: localUpdated.name, description: localUpdated.description,
                        startDate: startDate, endDate: endDate, location: location,
                        notes: localUpdated.notes, packId: localUpdated.packId,
                        checklist: localUpdated.checklist, log: localUpdated.log, excludedFromStats: localUpdated.isExcludedFromStats,
                        weatherAlerts: localUpdated.sendsWeatherAlerts,
                        trailId: localUpdated.trailId, trailName: localUpdated.trailName,
                        activity: localUpdated.activity
                    )
                } catch {
                    updated = localUpdated
                    queueUpdate()
                }
            } else {
                updated = localUpdated
                queueUpdate()
            }
            // A newer edit made meanwhile stays; its own response lands next.
            guard writeVersions[tripId] == version else { return }
            if let idx = trips.firstIndex(where: { $0.id == tripId }) {
                trips[idx] = updated
            }
            upsertCachedTrip(updated, context: context)
        }
        writeChains[tripId] = write
        await write.value
    }

    /// Saves a trip's Before-you-go list. Local-first: the change shows and is
    /// cached synchronously — so a second quick tick builds on the first — then
    /// goes out through the outbox, whose updates collapse to the latest and
    /// replay in order, so ticks can't land out of order and an offline edit
    /// syncs when the connection returns.
    func updateChecklist(_ tripId: String, _ checklist: [TripChecklistItem], context: ModelContext? = nil) {
        guard let idx = trips.firstIndex(where: { $0.id == tripId }) else { return }
        let trip = trips[idx]
        let updated = rebuildTrip(
            trip,
            name: trip.name,
            description: trip.description,
            startDate: trip.startDate,
            endDate: trip.endDate,
            location: trip.location,
            notes: trip.notes,
            packId: trip.packId,
            checklist: checklist,
            updatedAt: Date.iso8601Now()
        )
        trips[idx] = updated
        upsertCachedTrip(updated, context: context)

        var payload = TripMutationPayload(
            name: trip.name,
            description: trip.description,
            startDate: trip.startDate,
            endDate: trip.endDate,
            latitude: trip.location?.latitude,
            longitude: trip.location?.longitude,
            locationName: trip.location?.name,
            notes: trip.notes,
            packId: trip.packId,
            checklist: checklist,
            log: trip.log,
            excludedFromStats: trip.excludedFromStats
        )
        payload.carryLifecycle(of: trip)
        outbox.enqueue(
            entityType: .trip,
            entityId: tripId,
            operation: .update,
            payload: OutboxService.encode(payload),
            context: context
        )
        let outbox = outbox
        Task {
            // A flush already draining the queue may have started before this row
            // was written; wait it out so the edit isn't left for the next foreground.
            while outbox.isFlushing { try? await Task.sleep(for: .milliseconds(200)) }
            await outbox.flush(context: context)
        }
    }

    /// Starts or finishes a trip. Local-first through the outbox like the
    /// Before-you-go list, so tapping Start Trip at a trailhead with no signal
    /// still marks the trip in progress and syncs later.
    func setLifecycle(_ tripId: String, status: TripStatus, at date: Date = Date(), context: ModelContext? = nil) {
        guard let trip = trips.first(where: { $0.id == tripId }) else { return }
        var updated = rebuildTrip(
            trip, name: trip.name, description: trip.description, startDate: trip.startDate,
            endDate: trip.endDate, location: trip.location, notes: trip.notes, packId: trip.packId,
            checklist: trip.checklist, updatedAt: Date.iso8601Now()
        )
        updated.status = status
        switch status {
        case .planned:
            updated.startedAt = nil
            updated.completedAt = nil
        case .inProgress:
            updated.startedAt = date.iso8601String()
            updated.completedAt = nil
        case .complete:
            updated.completedAt = date.iso8601String()
            #if os(iOS)
            // Ending a trip ends its recording and guidance, whichever button ended it.
            if TripGuide.shared.isGuiding(tripId: tripId) { TripGuide.shared.stop() }
            WakeWordListener.shared.disarm(tripId: tripId)
            if TrackRecorder.shared.isRecording(tripId: tripId), let track = TrackRecorder.shared.stop(),
               track.logRoute != nil {
                updated.log = track.applied(to: updated.log)
            }
            #endif
        }
        applyLocalUpdate(updated, context: context)
    }

    /// Sets or clears (empty array) the route the user plans to follow.
    func setPlannedRoute(_ tripId: String, _ route: [TripRoutePoint], context: ModelContext? = nil) {
        guard let trip = trips.first(where: { $0.id == tripId }) else { return }
        var updated = rebuildTrip(
            trip, name: trip.name, description: trip.description, startDate: trip.startDate,
            endDate: trip.endDate, location: trip.location, notes: trip.notes, packId: trip.packId,
            checklist: trip.checklist, updatedAt: Date.iso8601Now()
        )
        updated.plannedRoute = route.isEmpty ? nil : route
        applyLocalUpdate(updated, context: context, plannedRoute: route)
    }

    /// Shows and caches an edited trip immediately, then queues it for the server.
    private func applyLocalUpdate(_ updated: Trip, context: ModelContext?, plannedRoute: [TripRoutePoint]? = nil) {
        guard let idx = trips.firstIndex(where: { $0.id == updated.id }) else { return }
        trips[idx] = updated
        upsertCachedTrip(updated, context: context)

        var payload = TripMutationPayload(
            name: updated.name,
            description: updated.description,
            startDate: updated.startDate,
            endDate: updated.endDate,
            latitude: updated.location?.latitude,
            longitude: updated.location?.longitude,
            locationName: updated.location?.name,
            notes: updated.notes,
            packId: updated.packId,
            checklist: updated.checklist,
            log: updated.log,
            excludedFromStats: updated.excludedFromStats
        )
        payload.carryLifecycle(of: updated)
        // An explicit empty route clears it on the server.
        if let plannedRoute { payload.plannedRoute = plannedRoute }
        outbox.enqueue(
            entityType: .trip,
            entityId: updated.id,
            operation: .update,
            payload: OutboxService.encode(payload),
            context: context
        )
        let outbox = outbox
        Task {
            while outbox.isFlushing { try? await Task.sleep(for: .milliseconds(200)) }
            await outbox.flush(context: context)
        }
    }

    /// Optimistic delete. An unreachable server queues the delete for replay rather
    /// than resurrecting the trip, matching create/update behaviour. Never throws.
    func deleteTrip(_ tripId: String, context: ModelContext? = nil) async {
        guard let idx = trips.firstIndex(where: { $0.id == tripId }) else { return }
        trips.remove(at: idx)
        deleteCachedTrip(tripId, context: context)

        func queueDelete() {
            outbox.enqueue(
                entityType: .trip,
                entityId: tripId,
                operation: .delete,
                context: context
            )
        }

        guard canUseRemotePersonalStore else {
            queueDelete()
            return
        }
        do {
            try await service.deleteTrip(tripId)
        } catch {
            queueDelete()
        }
    }

    private func makeLocalTrip(
        name: String,
        description: String?,
        startDate: Date?,
        endDate: Date?,
        location: TripLocationBody?,
        notes: String?,
        packId: String?
    ) -> Trip {
        let now = Date.iso8601Now()
        // A plain client UUID — the scheme the server accepts on create — so an
        // offline trip is syncable as-is. No `local-` prefix to reconcile later.
        return Trip(
            id: UUID().uuidString.lowercased(),
            name: name,
            description: description,
            notes: notes,
            location: location.map { TripLocation(latitude: $0.latitude, longitude: $0.longitude, name: $0.name) },
            startDate: startDate?.iso8601String(),
            endDate: endDate?.iso8601String(),
            userId: nil,
            packId: packId,
            checklist: nil,
            deleted: false,
            createdAt: now,
            updatedAt: now
        )
    }

    private func rebuildTrip(
        _ trip: Trip,
        name: String,
        description: String?,
        startDate: String?,
        endDate: String?,
        location: TripLocation?,
        notes: String?,
        packId: String?,
        checklist: [TripChecklistItem]?,
        updatedAt: String
    ) -> Trip {
        Trip(
            id: trip.id,
            name: name,
            description: description,
            notes: notes,
            location: location,
            startDate: startDate,
            endDate: endDate,
            userId: trip.userId,
            packId: packId,
            checklist: checklist,
            deleted: trip.deleted,
            createdAt: trip.createdAt,
            updatedAt: updatedAt,
            status: trip.status,
            startedAt: trip.startedAt,
            completedAt: trip.completedAt,
            plannedRoute: trip.plannedRoute,
            log: trip.log,
            excludedFromStats: trip.excludedFromStats,
            weatherAlerts: trip.weatherAlerts,
            trailId: trip.trailId,
            trailName: trip.trailName,
            activity: trip.activity
        )
    }

    private func upsertCachedTrip(_ trip: Trip, context: ModelContext?) {
        guard let context else { return }
        if let existing = try? context.fetch(FetchDescriptor<CachedTrip>(predicate: #Predicate { $0.id == trip.id })).first {
            existing.name = trip.name
            existing.tripDescription = trip.description
            existing.startDate = trip.startDate
            existing.endDate = trip.endDate
            existing.locationName = trip.location?.name
            existing.packId = trip.packId
            existing.jsonData = try? JSONEncoder().encode(trip)
            existing.cachedAt = Date()
        } else {
            context.insert(CachedTrip(from: trip))
        }
        try? context.save()
    }

    private func deleteCachedTrip(_ tripId: String, context: ModelContext?) {
        guard let context else { return }
        if let cached = try? context.fetch(FetchDescriptor<CachedTrip>(predicate: #Predicate { $0.id == tripId })).first {
            context.delete(cached)
            try? context.save()
        }
    }
}
