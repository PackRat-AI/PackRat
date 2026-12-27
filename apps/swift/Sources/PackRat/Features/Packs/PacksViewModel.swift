import Foundation
import Observation
import SwiftData

@Observable
@MainActor
final class PacksViewModel {
    var packs: [Pack] = []
    /// Other people's packs shown in Explore. Held here rather than in the list
    /// so the Mac and iPad detail pane and pack windows can resolve them too.
    var publicPacks: [Pack] = []
    /// Packs other people share with the user, opened this session. Never
    /// cached or listed with the user's own packs; item edits by an Editor go
    /// through the same paths as the user's own packs.
    var sharedPacks: [Pack] = []
    /// The last Explore list any window fetched, so a pack window opened from
    /// Explore can show its pack at once instead of fetching it again.
    private static var lastPublicPacks: [Pack] = []
    var isLoading = false
    var isCacheLoaded = false
    var error: String?
    var searchText = ""

    let service: PackService
    private let outbox: OutboxService
    private let lane = SyncLane()

    // `OutboxService.shared` is main-actor isolated, and a default argument is
    // evaluated in the *caller's* context rather than the callee's — which is a
    // hard error in the Swift 6 language mode. Taking `nil` and resolving the
    // singleton in the body keeps the default inside this @MainActor type while
    // leaving the injection point open for tests.
    init(service: PackService = .shared, outbox: OutboxService? = nil) {
        self.service = service
        self.outbox = outbox ?? .shared
        self.publicPacks = Self.lastPublicPacks
        self.fetchExplorePage = { [service] query, limit, offset in
            try await service.explorePacks(
                limit: limit, offset: offset, search: query.search, category: query.category
            )
        }
    }

    // MARK: - Explore paging

    /// What Explore is filtered by. Applied by the server across every public
    /// pack, not just the pages already loaded.
    struct ExploreQuery: Equatable, Sendable {
        var search: String = ""
        var category: PackCategory?

        /// The query as the server sees it: surrounding whitespace is ignored.
        var normalized: ExploreQuery {
            ExploreQuery(search: search.trimmingCharacters(in: .whitespacesAndNewlines), category: category)
        }
    }

    static let explorePageSize = 30

    /// The filter Explore should show. `loadPublicPacks()` loads page one of it.
    var exploreQuery = ExploreQuery()
    /// The filter `publicPacks` was loaded with, or `nil` before any page has
    /// arrived — lets a view tell whether a reload is needed.
    private(set) var loadedExploreQuery: ExploreQuery?
    private(set) var isLoadingPublic = false
    private(set) var isLoadingMorePublic = false
    private(set) var hasMorePublic = true
    /// Server offset of the next page: rows received so far, tombstones included.
    private var publicOffset = 0
    /// Bumped by every first-page load, so a response for an older filter, or
    /// a next page requested before the reset, is dropped rather than shown.
    private var exploreGeneration = 0
    /// One Explore page. Injectable so paging can be tested without a server.
    var fetchExplorePage: @Sendable (ExploreQuery, Int, Int) async throws -> [Pack]

    var currentPage = 1
    var hasMore = true
    private let pageSize = 30
    private var canUseRemotePersonalStore: Bool {
        NetworkMonitor.shared.isConnected && KeychainService.shared.sessionToken != nil
    }

    var filteredPacks: [Pack] {
        guard !searchText.isEmpty else { return packs }
        return packs.filter {
            $0.name.localizedCaseInsensitiveContains(searchText)
            || ($0.description?.localizedCaseInsensitiveContains(searchText) ?? false)
        }
    }

    /// Picks up pack mutations made in another window (#2667).
    ///
    /// Reconciles in place from `PackRevisionStore` rather than refetching, so
    /// a window that is merely displaying a pack does not issue a network call
    /// every time a different window edits it. Only packs this view model
    /// already holds are updated — see `PackRevisionStore.reconcile`.
    /// The user's own pack with this id, or an Explore pack if it isn't theirs.
    func pack(withId id: String) -> Pack? {
        packs.first { $0.id == id }
            ?? sharedPacks.first { $0.id == id }
            ?? publicPacks.first { $0.id == id }
            ?? lookedUpPacks[id]
    }

    /// Fetches a pack someone shares with the user and keeps it for this
    /// session, replacing any earlier copy.
    @discardableResult
    func loadSharedPack(_ id: String) async throws -> Pack {
        let fresh = try await service.getPack(id)
        if let index = sharedPacks.firstIndex(where: { $0.id == id }) {
            sharedPacks[index] = fresh
        } else {
            sharedPacks.append(fresh)
        }
        return fresh
    }

    /// Drops a shared pack the user left or was removed from.
    func forgetSharedPack(_ id: String) {
        sharedPacks.removeAll { $0.id == id }
    }

    /// Makes the user's own copy of a pack someone shares with them. Photos
    /// keep pointing at the originals, by full URL, since they live under
    /// whoever took them.
    func copyPack(_ source: Pack, context: ModelContext? = nil) async throws -> Pack {
        let copy = await createPack(
            name: "\(source.name) (Copy)", description: source.description,
            category: source.category?.rawValue, isPublic: false, context: context
        )
        for item in source.activeItems {
            let photo = item.photoReference.map { $0.contains("://") ? $0 : "\(APIClient.r2PublicURL)/\($0)" }
            try await addItem(
                to: copy.id, name: item.name, weight: item.weight, weightUnit: item.weightUnit.rawValue,
                quantity: item.quantity, category: item.category, consumable: item.consumable,
                worn: item.worn, notes: item.notes, catalogItemId: item.catalogItemId,
                image: photo, context: context
            )
        }
        return packs.first { $0.id == copy.id } ?? copy
    }

    func isSharedPack(_ id: String) -> Bool {
        !packs.contains { $0.id == id } && sharedPacks.contains { $0.id == id }
    }

    /// Applies `change` to the user's own pack or a shared one, and saves it
    /// where that pack lives. Returns false when neither holds the pack.
    @discardableResult
    private func mutatePack(_ packId: String, context: ModelContext?, _ change: (Pack) -> Pack) -> Bool {
        if let index = packs.firstIndex(where: { $0.id == packId }) {
            packs[index] = change(packs[index])
            upsertCachedPack(packs[index], context: context)
            return true
        }
        if let index = sharedPacks.firstIndex(where: { $0.id == packId }) {
            sharedPacks[index] = change(sharedPacks[index])
            return true
        }
        return false
    }

    private func heldPack(_ packId: String) -> Pack? {
        packs.first { $0.id == packId } ?? sharedPacks.first { $0.id == packId }
    }

    /// Loads the first page of Explore for `exploreQuery`, replacing what is
    /// shown. Keeps the last good list when offline.
    func loadPublicPacks() async {
        exploreGeneration += 1
        let generation = exploreGeneration
        let query = exploreQuery.normalized
        isLoadingPublic = true
        isLoadingMorePublic = false
        defer { if generation == exploreGeneration { isLoadingPublic = false } }
        do {
            let page = try await fetchExplorePage(query, Self.explorePageSize, 0)
            guard generation == exploreGeneration else { return }
            publicPacks = Self.dedupedById(page.activePacks)
            publicOffset = page.count
            // Raw count, not the filtered one: a page holding tombstones is
            // still a full page.
            hasMorePublic = page.count == Self.explorePageSize
            loadedExploreQuery = query
            Self.lastPublicPacks = publicPacks
        } catch {}
    }

    /// Appends the next Explore page once `current` — the row just shown — is
    /// among the last few. Does nothing while another Explore load is running.
    func loadMorePublicPacksIfNeeded(current pack: Pack) async {
        let tail = publicPacks.suffix(5).map(\.id)
        guard tail.contains(pack.id) else { return }
        await loadMorePublicPacks()
    }

    func loadMorePublicPacks() async {
        guard hasMorePublic, !isLoadingPublic, !isLoadingMorePublic,
              let query = loadedExploreQuery else { return }
        let generation = exploreGeneration
        isLoadingMorePublic = true
        defer { if generation == exploreGeneration { isLoadingMorePublic = false } }
        do {
            let page = try await fetchExplorePage(query, Self.explorePageSize, publicOffset)
            guard generation == exploreGeneration else { return }
            // Packs edited while paging move up the order, so a later page can
            // repeat one already shown; ids must stay unique for `List`.
            let known = Set(publicPacks.map(\.id))
            publicPacks.append(contentsOf: Self.dedupedById(page.activePacks).filter { !known.contains($0.id) })
            publicOffset += page.count
            hasMorePublic = page.count == Self.explorePageSize
            Self.lastPublicPacks = publicPacks
        } catch {}
    }

    /// A pack opened by id that is neither the user's nor on a loaded Explore
    /// page, e.g. a pack window restored for a pack deep in Explore.
    private var lookedUpPacks: [String: Pack] = [:]

    /// Fetches one pack by id so it can be shown without paging Explore to it.
    func lookUpPack(_ id: String) async {
        guard pack(withId: id) == nil,
              let found = try? await service.getPack(id),
              !found.deleted else { return }
        lookedUpPacks[id] = found
    }

    private static func dedupedById(_ packs: [Pack]) -> [Pack] {
        var seen = Set<String>()
        return packs.filter { seen.insert($0.id).inserted }
    }

    /// Copies someone else's pack into My Packs and returns the copy, or `nil`
    /// when the account changed while the request was in flight — the copy
    /// belongs to the account that asked for it, not the one signed in now.
    ///
    /// Needs the server: the copy is made there, items included. `newId` is
    /// reused across retries of the same tap so a request that landed but whose
    /// response was lost replays the same copy rather than making another.
    func duplicatePack(
        _ sourceId: String,
        newId: String,
        context: ModelContext? = nil
    ) async throws -> Pack? {
        let owner = AccountScope.currentOwnerId
        let copy = try await service.duplicatePack(sourceId, newId: newId)
        return adoptDuplicatedPack(copy, requestedBy: owner, context: context) ? copy : nil
    }

    /// Ids of packs adopted by a duplicate, stamped with `adoptionGeneration`,
    /// so a list refresh already in flight keeps copies made while it ran.
    private var adoptedGenerations: [String: Int] = [:]
    private var adoptionGeneration = 0

    /// Puts a freshly duplicated pack at the top of My Packs. A replayed
    /// duplicate returns a pack already in the list, so it replaces that entry
    /// rather than appearing twice.
    ///
    /// Returns `false` and changes nothing when `owner` (the account that made
    /// the request) is no longer the signed-in account.
    @discardableResult
    func adoptDuplicatedPack(
        _ copy: Pack,
        requestedBy owner: String?,
        currentOwner: String? = AccountScope.currentOwnerId,
        context: ModelContext? = nil
    ) -> Bool {
        guard owner == currentOwner else { return false }
        packs.removeAll { $0.id == copy.id }
        packs.insert(copy, at: 0)
        adoptionGeneration += 1
        adoptedGenerations[copy.id] = adoptionGeneration
        upsertCachedPack(copy, context: context)
        return true
    }

    /// Drops a pack from Explore, e.g. once it stops being public.
    func removePublicPack(_ packId: String) {
        publicPacks.removeAll { $0.id == packId }
        Self.lastPublicPacks = publicPacks
    }

    func adoptExternalRevisions() {
        let reconciled = PackRevisionStore.shared.reconcile(packs)
        // Assigning unconditionally would invalidate every observing view on
        // each publish, including the window that made the write. `Pack` comes
        // from generated code and is not Equatable, so compare on the fields
        // that change on a write: the id list and each pack's `updatedAt`,
        // which `rebuildPack` restamps on every mutation.
        let fingerprint = reconciled.map { "\($0.id)@\($0.updatedAt ?? "")#\($0.itemCount)" }
        let current = packs.map { "\($0.id)@\($0.updatedAt ?? "")#\($0.itemCount)" }
        guard fingerprint != current else { return }
        packs = reconciled
    }

    // Load cached packs instantly from SwiftData, then refresh from network
    func load(context: ModelContext? = nil) async {
        if VisualSampleData.isEnabled && !packs.isEmpty {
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
            // Import packs the Expo build kept only on device — guest-mode content and
            // writes that never synced — before the cache read, so they show up on this
            // first launch rather than after a restart.
            ExpoLocalDataMigration.runIfNeeded(context: context, outbox: outbox)
            // Only the current account's (or the guest's) rows: another
            // account's packs stay on the device but out of sight.
            let owner = AccountScope.currentOwnerId
            let cached = (try? context.fetch(FetchDescriptor<CachedPack>(
                predicate: #Predicate { $0.ownerUserId == owner },
                sortBy: [SortDescriptor(\.cachedAt, order: .reverse)]
            ))) ?? []
            let cachedPacks = cached.compactMap { $0.toPack() }.activePacks
            if !cachedPacks.isEmpty {
                packs = cachedPacks
            }
            isCacheLoaded = true
        }

        isLoading = packs.isEmpty
        error = nil
        defer { isLoading = false }

        guard canUseRemotePersonalStore else {
            if packs.isEmpty { isCacheLoaded = true }
            return
        }

        do {
            let refreshStart = adoptionGeneration
            let fresh = try await service.listPacks(page: 1, limit: pageSize)
            let active = mergingAdoptions(since: refreshStart, into: fresh.activePacks)
            packs = active
            PendingItemPhotos.prune(keeping: Set(active.flatMap { $0.items ?? [] }.compactMap(\.image)))
            currentPage = 1
            // Page-size comparison stays on the raw response: filtering shrinks
            // the array, and testing the filtered count would end pagination
            // early on a page that happened to contain tombstones.
            hasMore = fresh.count == pageSize
            if let context {
                writeCachePacks(active, context: context)
            }
        } catch {
            if packs.isEmpty {
                // Keep the personal store local-first: an unavailable refresh
                // should not replace an otherwise usable empty local library
                // with a blocking connection error.
                isCacheLoaded = true
            } else {
                self.error = error.localizedDescription
            }
        }
    }

    /// Keeps duplicates adopted after a refresh started: the server's list was
    /// read before they existed, so replacing `packs` outright would drop them.
    func mergingAdoptions(since generation: Int, into fresh: [Pack]) -> [Pack] {
        let freshIds = Set(fresh.map(\.id))
        let late = packs.filter {
            (adoptedGenerations[$0.id] ?? 0) > generation && !freshIds.contains($0.id)
        }
        return late + fresh
    }

    func loadMore() async {
        guard hasMore, !isLoading, canUseRemotePersonalStore else { return }
        let nextPage = currentPage + 1
        isLoading = true
        defer { isLoading = false }
        do {
            let more = try await service.listPacks(page: nextPage, limit: pageSize)
            // Dedupe by id: `load()` can reassign `packs` while this page is in
            // flight, and appending blindly then showed the same pack twice —
            // duplicate ids also collide in `ForEach` identity, so the duplicates
            // were visible rather than harmless.
            let known = Set(packs.map(\.id))
            packs.append(contentsOf: more.activePacks.filter { !known.contains($0.id) })
            currentPage = nextPage
            hasMore = more.count == pageSize
        } catch { }
    }

    /// Clears every trace of the signed-in user's packs, including the on-disk
    /// cache. Without this, signing in as a different user briefly showed the
    /// previous user's packs from SwiftData, and a re-sign-in as the same user
    /// kept stale pagination state.
    func reset(context: ModelContext? = nil) {
        packs = []
        publicPacks = []
        sharedPacks = []
        Self.lastPublicPacks = []
        exploreGeneration += 1
        exploreQuery = ExploreQuery()
        loadedExploreQuery = nil
        isLoadingPublic = false
        isLoadingMorePublic = false
        hasMorePublic = true
        publicOffset = 0
        lookedUpPacks = [:]
        isLoading = false
        isCacheLoaded = false
        error = nil
        searchText = ""
        currentPage = 1
        hasMore = true
        adoptedGenerations = [:]

        if let context {
            // Only this account's rows; another account's stay dormant.
            for row in AccountData.rows(CachedPack.self, owner: AccountScope.currentOwnerId, in: context) {
                context.delete(row)
            }
            try? context.save()
        }
    }

    private func writeCachePacks(_ freshPacks: [Pack], context: ModelContext) {
        let existing = AccountData.rows(CachedPack.self, owner: AccountScope.currentOwnerId, in: context)
        let existingMap = Dictionary(uniqueKeysWithValues: existing.map { ($0.id, $0) })
        for pack in freshPacks {
            if let cached = existingMap[pack.id] {
                cached.name = pack.name
                cached.packDescription = pack.description
                cached.totalWeight = pack.totalWeight
                cached.baseWeight = pack.baseWeight
                cached.jsonData = try? JSONEncoder().encode(pack)
                cached.cachedAt = Date()
            } else {
                context.insert(CachedPack(from: pack))
            }
        }
        // Prune removed packs
        let freshIds = Set(freshPacks.map(\.id))
        for cached in existing where !freshIds.contains(cached.id) {
            context.delete(cached)
        }
        try? context.save()
    }

    /// Never throws: an unreachable server queues the create for replay instead of
    /// failing at the call site. Surfaced failures come from `OutboxService.failedCount`.
    @discardableResult
    func createPack(
        name: String,
        description: String?,
        category: String?,
        isPublic: Bool,
        context: ModelContext? = nil
    ) async -> Pack {
        let localPack = makeLocalPack(name: name, description: description, category: category, isPublic: isPublic)
        let payload = PackMutationPayload(
            name: name, description: description, category: category, isPublic: isPublic
        )

        func queueCreate() {
            outbox.enqueue(
                entityType: .pack,
                entityId: localPack.id,
                operation: .create,
                payload: OutboxService.encode(payload),
                context: context
            )
        }

        guard canUseRemotePersonalStore else {
            packs.insert(localPack, at: 0)
            upsertCachedPack(localPack, context: context)
            queueCreate()
            return localPack
        }

        let pack: Pack
        do {
            // Send the local id so a retry can't create a duplicate record.
            pack = try await service.createPack(
                id: localPack.id, name: name, description: description,
                category: category, isPublic: isPublic
            )
        } catch {
            pack = localPack
            queueCreate()
        }
        packs.insert(pack, at: 0)
        upsertCachedPack(pack, context: context)
        return pack
    }

    /// Creates a pack from a season suggestion and adds its items. Works offline
    /// like `createPack`: the pack and its items queue in order for replay.
    func createPack(
        fromSuggestion suggestion: SeasonSuggestion,
        context: ModelContext? = nil
    ) async throws -> Pack {
        let pack = await createPack(
            name: suggestion.name,
            description: suggestion.description,
            category: suggestion.category.flatMap(PackCategory.init(rawValue:))?.rawValue,
            isPublic: false,
            context: context
        )
        for item in suggestion.items ?? [] {
            try await addItem(
                to: pack.id, name: item.name, weight: item.weight, weightUnit: item.weightUnit,
                quantity: item.quantity, category: item.category,
                consumable: item.consumable ?? false, worn: item.worn ?? false,
                notes: item.notes ?? item.description,
                catalogItemId: item.catalogItemId, image: item.image,
                context: context
            )
        }
        return packs.first(where: { $0.id == pack.id }) ?? pack
    }

    // MARK: Templates

    /// Copies a template's items into an existing pack and merges them into the
    /// local pack so the list and detail reflect the new items without a reload.
    @discardableResult
    func applyTemplate(
        _ templateId: String,
        toPack packId: String,
        templateService: PackTemplateService = .shared,
        context: ModelContext? = nil
    ) async throws -> Pack? {
        let added = try await templateService.applyToPack(templateId: templateId, packId: packId)
        guard let idx = packs.firstIndex(where: { $0.id == packId }) else { return nil }
        let updated = rebuildPack(packs[idx], items: packs[idx].activeItems + added)
        packs[idx] = updated
        upsertCachedPack(updated, context: context)
        return updated
    }

    /// Creates a pack named `name` and fills it from the template.
    ///
    /// Unlike `createPack`, this needs the server: the copy happens there, so an
    /// offline create can't be queued and completed later. If the copy fails
    /// after the pack exists, the error carries the pack so the caller can retry
    /// against it instead of creating a second one.
    func createPack(
        fromTemplate template: PackTemplate,
        name: String,
        templateService: PackTemplateService = .shared,
        context: ModelContext? = nil
    ) async throws -> Pack {
        let category = template.category.flatMap(PackCategory.init(rawValue:))?.rawValue
        let pack = try await service.createPack(
            name: name, description: template.description, category: category, isPublic: false
        )
        packs.insert(pack, at: 0)
        upsertCachedPack(pack, context: context)
        do {
            return try await applyTemplate(
                template.id, toPack: pack.id, templateService: templateService, context: context
            ) ?? pack
        } catch {
            throw TemplateApplyError.itemsNotAdded(pack: pack, underlying: error)
        }
    }

    func updatePack(
        _ packId: String,
        name: String,
        description: String?,
        category: String?,
        isPublic: Bool,
        context: ModelContext? = nil
    ) async throws {
        guard let existing = packs.first(where: { $0.id == packId }) else { return }
        let localUpdated = rebuildPack(
            existing,
            name: name,
            description: description,
            category: PackCategory(rawValue: category ?? ""),
            isPublic: isPublic,
            updatedAt: Date.iso8601Now()
        )

        let payload = PackMutationPayload(
            name: name, description: description, category: category, isPublic: isPublic
        )
        func queueUpdate() {
            outbox.enqueue(
                entityType: .pack,
                entityId: packId,
                operation: .update,
                payload: OutboxService.encode(payload),
                context: context
            )
        }

        let updated: Pack
        if canUseRemotePersonalStore {
            do {
                updated = try await service.updatePack(
                    packId, name: name, description: description, category: category, isPublic: isPublic
                )
            } catch {
                updated = localUpdated
                queueUpdate()
            }
        } else {
            updated = localUpdated
            queueUpdate()
        }
        if let idx = packs.firstIndex(where: { $0.id == packId }) {
            packs[idx] = updated
        }
        upsertCachedPack(updated, context: context)
    }

    /// Optimistic delete. The removal always sticks locally — an unreachable server
    /// queues the delete for replay rather than resurrecting the pack, so delete now
    /// behaves like create and update. Never throws, for the same reason.
    func deletePack(_ packId: String, context: ModelContext? = nil) async {
        guard let idx = packs.firstIndex(where: { $0.id == packId }) else { return }
        packs.remove(at: idx)
        deleteCachedPack(packId, context: context)

        func queueDelete() {
            outbox.enqueue(
                entityType: .pack,
                entityId: packId,
                operation: .delete,
                context: context
            )
        }

        guard canUseRemotePersonalStore else {
            queueDelete()
            return
        }
        do {
            try await service.deletePack(packId)
        } catch {
            queueDelete()
        }
    }

    @discardableResult
    func addItem(to packId: String, name: String, weight: Double?, weightUnit: String?,
                 quantity: Int?, category: String?, consumable: Bool, worn: Bool, notes: String?,
                 catalogItemId: Int? = nil, image: String? = nil, gearItemId: String? = nil,
                 userId: String? = nil,
                 context: ModelContext? = nil) async throws -> PackItem {
        let isShared = isSharedPack(packId)
        let userId = userId ?? (isShared ? AccountScope.currentOwnerId : nil)
        let localItem = makeLocalItem(
            packId: packId, name: name, weight: weight, weightUnit: weightUnit,
            quantity: quantity, category: category, consumable: consumable, worn: worn, notes: notes,
            catalogItemId: catalogItemId, image: image, gearItemId: gearItemId, userId: userId
        )
        // A create carries the complete record: the API requires a weight, so a
        // name-only item queues as weighing nothing rather than leaving it out.
        let payload = PackItemMutationPayload(
            name: name, weight: weight ?? 0, weightUnit: weightUnit ?? WeightUnit.g.rawValue,
            quantity: quantity ?? 1,
            category: category, consumable: consumable, worn: worn, notes: notes,
            catalogItemId: catalogItemId, image: image, gearItemId: gearItemId,
            photoOwnerId: userId
        )
        var queuedPayload = payload
        if isShared { queuedPayload.photoAsURL = true }
        func queueCreate() {
            outbox.enqueue(
                entityType: .packItem,
                entityId: localItem.id,
                operation: .create,
                parentId: packId,
                payload: OutboxService.encode(queuedPayload),
                context: context
            )
        }

        // Shown at once; the send to the server runs behind on the lane.
        var stored = localItem
        stored.gearItemId = gearItemId
        mutatePack(packId, context: context) { pack in
            rebuildPack(pack, items: (pack.items ?? []) + [stored])
        }
        lane.run { [self] in
            guard canUseRemotePersonalStore else { return queueCreate() }
            do {
                // A photo saved on the device uploads first; without signal the
                // whole create queues with the photo still on disk.
                let sentImage = try await PackItemPhotoUpload.resolve(image, ownerId: userId, asURL: isShared)
                var saved = try await service.addItem(
                    to: packId, id: localItem.id, name: name, weight: weight, weightUnit: weightUnit,
                    quantity: quantity, category: category, consumable: consumable, worn: worn, notes: notes,
                    catalogItemId: catalogItemId, image: sentImage, gearItemId: gearItemId
                )
                if sentImage != image { PendingItemPhotos.remove(image) }
                // The server echoes the link once it knows the column; until every
                // deployment does, keep the one this client asked for.
                if saved.gearItemId == nil { saved.gearItemId = gearItemId }
                replaceItem(saved, in: packId, ifUnchangedFrom: stored, context: context)
            } catch {
                queueCreate()
            }
        }
        return stored
    }

    /// Adds several catalog items to a pack in one pass.
    ///
    /// Sequential rather than concurrent, matching Expo's `useBulkAddCatalogItems`:
    /// each add mutates the same pack row server-side, so parallel writes race on
    /// the pack's recomputed weights. Returns the number added — a partial
    /// failure still keeps whatever succeeded rather than rolling back, so the
    /// caller can report "added 3 of 5".
    @discardableResult
    func addCatalogItems(
        _ selections: [(item: CatalogItem, quantity: Int)],
        to packId: String,
        context: ModelContext? = nil
    ) async -> (added: Int, failed: Int) {
        var added = 0
        var failed = 0
        for selection in selections {
            let item = selection.item
            do {
                try await addItem(
                    to: packId,
                    name: item.name,
                    weight: item.weight,
                    // Catalog weight/unit are both optional — an item with no
                    // published weight is added at 0 g for the user to fill in
                    // rather than being skipped.
                    weightUnit: item.weightUnit?.rawValue,
                    quantity: selection.quantity,
                    // Expo sends the item's own category or '' and lets the
                    // server bucket it; keep the first catalog facet instead so
                    // the pack's category grouping stays meaningful.
                    category: item.categories?.first,
                    consumable: false,
                    worn: false,
                    notes: nil,
                    catalogItemId: item.id,
                    image: item.primaryImage,
                    context: context
                )
                added += 1
            } catch {
                failed += 1
            }
        }
        return (added, failed)
    }

    /// Adds vision-detected items to a pack.
    ///
    /// Weight comes from the best catalog match when there is one — the vision
    /// model returns a name/category/quantity but never a weight, so an
    /// unmatched detection lands at 0 g for the user to fill in.
    @discardableResult
    func addDetectedItems(
        _ detections: [DetectedItemWithMatches],
        to packId: String,
        context: ModelContext? = nil
    ) async -> (added: Int, failed: Int) {
        var added = 0
        var failed = 0
        for detection in detections {
            let detected = detection.detected
            let match = detection.primaryMatch
            do {
                try await addItem(
                    to: packId,
                    name: detected.name,
                    weight: match?.weight,
                    weightUnit: match?.weightUnit?.rawValue,
                    quantity: detected.quantity,
                    category: detected.category.isEmpty ? match?.categories?.first : detected.category,
                    consumable: detected.consumable,
                    worn: detected.worn,
                    notes: detected.notes,
                    catalogItemId: match?.id,
                    image: match?.primaryImage,
                    context: context
                )
                added += 1
            } catch {
                failed += 1
            }
        }
        return (added, failed)
    }

    func updateItem(_ itemId: String, in packId: String, name: String, weight: Double?,
                    weightUnit: String?, quantity: Int?, category: String?,
                    consumable: Bool, worn: Bool, notes: String?,
                    image photoEdit: PackItemPhotoEdit = .keep, userId: String? = nil,
                    context: ModelContext? = nil) async throws {
        if let held = heldPack(packId), let current = held.items?.first(where: { $0.id == itemId }) {
            let isShared = isSharedPack(packId)
            let image: String? = switch photoEdit {
            case .keep: current.image
            case .set(let value): value
            case .remove: nil
            }
            // The item keeps whoever added it. A new photo in a shared pack
            // uploads under the signed-in user, who may not be that person.
            let author = current.userId ?? userId
            let photoOwnerId = isShared ? (AccountScope.currentOwnerId ?? userId) : author
            let localUpdated = makeLocalItem(
                id: itemId,
                packId: packId,
                name: name,
                weight: weight ?? current.weight,
                weightUnit: weightUnit ?? current.weightUnit.rawValue,
                quantity: quantity ?? current.quantity,
                category: category ?? current.category,
                consumable: consumable,
                worn: worn,
                notes: notes ?? current.notes,
                // Carry these over like every other field above. makeLocalItem
                // defaults them to nil, so without this an edit to a
                // catalog-added item erases its catalog link and image.
                catalogItemId: current.catalogItemId,
                image: image,
                gearItemId: current.gearItemId,
                userId: author
            )
            let payload = PackItemMutationPayload(
                name: name,
                weight: weight ?? current.weight,
                weightUnit: weightUnit ?? current.weightUnit.rawValue,
                quantity: quantity ?? current.quantity,
                category: category ?? current.category,
                consumable: consumable,
                worn: worn,
                notes: notes ?? current.notes,
                catalogItemId: current.catalogItemId,
                image: image,
                clearsImage: photoEdit == .remove,
                photoOwnerId: photoOwnerId
            )
            var queuedPayload = payload
            if isShared { queuedPayload.photoAsURL = true }
            func queueUpdate() {
                outbox.enqueue(
                    entityType: .packItem,
                    entityId: itemId,
                    operation: .update,
                    parentId: packId,
                    payload: OutboxService.encode(queuedPayload),
                    context: context
                )
            }

            var stored = localUpdated
            if stored.gearItemId == nil { stored.gearItemId = current.gearItemId }
            mutatePack(packId, context: context) { pack in
                rebuildPack(pack, items: (pack.items ?? []).map { $0.id == itemId ? stored : $0 })
            }
            lane.run { [self] in
                guard canUseRemotePersonalStore else { return queueUpdate() }
                do {
                    var sentEdit = photoEdit
                    if case .set(let value) = photoEdit {
                        let sent = try await PackItemPhotoUpload.resolve(
                            value, ownerId: photoOwnerId, asURL: isShared
                        )
                        sentEdit = sent.map(PackItemPhotoEdit.set) ?? .remove
                    }
                    var saved = try await service.updateItem(
                        itemId, in: packId, name: name, weight: weight, weightUnit: weightUnit,
                        quantity: quantity, category: category, consumable: consumable, worn: worn, notes: notes,
                        image: sentEdit
                    )
                    if sentEdit != photoEdit, case .set(let value) = photoEdit { PendingItemPhotos.remove(value) }
                    if saved.gearItemId == nil { saved.gearItemId = current.gearItemId }
                    replaceItem(saved, in: packId, ifUnchangedFrom: stored, context: context)
                } catch {
                    queueUpdate()
                }
            }
        }
    }

    /// Optimistic item delete. Like `deletePack`, a failed or offline delete stays
    /// deleted locally and is queued for replay instead of being rolled back.
    func deleteItem(_ itemId: String, from packId: String, context: ModelContext? = nil) async throws {
        guard heldPack(packId)?.items?.contains(where: { $0.id == itemId }) == true else { return }
        mutatePack(packId, context: context) { pack in
            rebuildPack(pack, items: (pack.items ?? []).filter { $0.id != itemId })
        }

        func queueDelete() {
            outbox.enqueue(
                entityType: .packItem,
                entityId: itemId,
                operation: .delete,
                parentId: packId,
                context: context
            )
        }

        lane.run { [self] in
            guard canUseRemotePersonalStore else { return queueDelete() }
            do {
                try await service.deleteItem(itemId, from: packId)
            } catch {
                queueDelete()
            }
        }
    }

    /// Swaps in the server's copy of an item, unless the user changed or
    /// removed it locally while the send was in flight.
    private func replaceItem(_ saved: PackItem, in packId: String, ifUnchangedFrom sent: PackItem,
                             context: ModelContext?) {
        guard heldPack(packId)?.items?.first(where: { $0.id == saved.id })?.updatedAt == sent.updatedAt
        else { return }
        mutatePack(packId, context: context) { pack in
            rebuildPack(pack, items: (pack.items ?? []).map { $0.id == saved.id ? saved : $0 })
        }
    }

    private func makeLocalPack(name: String, description: String?, category: String?, isPublic: Bool) -> Pack {
        let now = Date.iso8601Now()
        // A plain client UUID — the same scheme the server accepts on create — so an
        // offline pack is syncable as-is. No `local-` prefix to reconcile later.
        return Pack(
            id: UUID().uuidString.lowercased(), userId: nil, name: name,
            description: description, category: PackCategory(rawValue: category ?? ""),
            isPublic: isPublic, image: nil, tags: nil, templateId: nil,
            deleted: false, isAIGenerated: false, items: [],
            totalWeight: 0, baseWeight: 0, wornWeight: 0, consumableWeight: 0,
            createdAt: now, updatedAt: now
        )
    }

    private func makeLocalItem(
        id: String = UUID().uuidString.lowercased(),
        packId: String,
        name: String,
        weight: Double?,
        weightUnit: String?,
        quantity: Int?,
        category: String?,
        consumable: Bool,
        worn: Bool,
        notes: String?,
        catalogItemId: Int? = nil,
        image: String? = nil,
        gearItemId: String? = nil,
        userId: String? = nil
    ) -> PackItem {
        let now = Date.iso8601Now()
        return PackItem(
            id: id,
            packId: packId,
            name: name,
            description: nil,
            weight: weight ?? 0,
            weightUnit: WeightUnit(rawValue: weightUnit ?? "g") ?? .g,
            quantity: quantity ?? 1,
            category: category,
            consumable: consumable,
            worn: worn,
            image: image,
            notes: notes,
            catalogItemId: catalogItemId,
            userId: userId,
            deleted: false,
            isAIGenerated: false,
            templateItemId: nil,
            createdAt: now,
            updatedAt: now,
            gearItemId: gearItemId
        )
    }

    private func rebuildPack(
        _ pack: Pack,
        name: String? = nil,
        description: String? = nil,
        category: PackCategory? = nil,
        isPublic: Bool? = nil,
        updatedAt: String? = nil
    ) -> Pack {
        return Pack(
            id: pack.id, userId: pack.userId, name: name ?? pack.name,
            description: description, category: category ?? pack.category,
            isPublic: isPublic ?? pack.isPublic, image: pack.image, tags: pack.tags,
            templateId: pack.templateId, deleted: pack.deleted,
            isAIGenerated: pack.isAIGenerated, items: pack.items,
            totalWeight: pack.totalWeight, baseWeight: pack.baseWeight,
            wornWeight: pack.wornWeight, consumableWeight: pack.consumableWeight,
            createdAt: pack.createdAt, updatedAt: updatedAt ?? pack.updatedAt
        )
    }

    private func rebuildPack(_ pack: Pack, items: [PackItem]) -> Pack {
        let total = items.reduce(0) { $0 + ($1.weightInGrams * Double($1.quantity)) }
        let base = items
            .filter { !$0.worn && !$0.consumable }
            .reduce(0) { $0 + ($1.weightInGrams * Double($1.quantity)) }
        let worn = items
            .filter(\.worn)
            .reduce(0) { $0 + ($1.weightInGrams * Double($1.quantity)) }
        let consumable = items
            .filter(\.consumable)
            .reduce(0) { $0 + ($1.weightInGrams * Double($1.quantity)) }
        return Pack(
            id: pack.id, userId: pack.userId, name: pack.name,
            description: pack.description, category: pack.category,
            isPublic: pack.isPublic, image: pack.image, tags: pack.tags,
            templateId: pack.templateId, deleted: pack.deleted,
            isAIGenerated: pack.isAIGenerated,
            items: items, totalWeight: total,
            baseWeight: base, wornWeight: worn,
            consumableWeight: consumable,
            createdAt: pack.createdAt, updatedAt: Date.iso8601Now()
        )
    }

    private func upsertCachedPack(_ pack: Pack, context: ModelContext?) {
        // Announce first, and outside the `context` guard: the other windows
        // need the new value whether or not this call site had a ModelContext
        // to persist through (#2667). Every mutation already funnels here, so
        // publishing at this choke point covers them all.
        PackRevisionStore.shared.publish(pack)

        guard let context else { return }
        if let existing = try? context.fetch(FetchDescriptor<CachedPack>(predicate: #Predicate { $0.id == pack.id })).first {
            existing.name = pack.name
            existing.packDescription = pack.description
            existing.category = pack.category?.rawValue
            existing.isPublic = pack.isPublic
            existing.totalWeight = pack.totalWeight
            existing.baseWeight = pack.baseWeight
            existing.wornWeight = pack.wornWeight
            existing.consumableWeight = pack.consumableWeight
            existing.imageURL = pack.image
            existing.jsonData = try? JSONEncoder().encode(pack)
            existing.cachedAt = Date()
        } else {
            context.insert(CachedPack(from: pack))
        }
        try? context.save()
    }

    private func deleteCachedPack(_ packId: String, context: ModelContext?) {
        PackRevisionStore.shared.publishDeletion(of: packId)

        guard let context else { return }
        if let cached = try? context.fetch(FetchDescriptor<CachedPack>(predicate: #Predicate { $0.id == packId })).first {
            context.delete(cached)
            try? context.save()
        }
    }
}

enum TemplateApplyError: LocalizedError {
    /// The pack was created but copying the template's items into it failed.
    case itemsNotAdded(pack: Pack, underlying: Error)

    var errorDescription: String? {
        switch self {
        case .itemsNotAdded(let pack, _):
            return "\u{201C}\(pack.name)\u{201D} was created, but its gear couldn\u{2019}t be added. Try again to add it."
        }
    }
}
