import Foundation
import SwiftData
import Testing
@testable import PackRat

// Offline re-authentication: what counts as an expired sign-in, and which
// account each piece of on-device data belongs to.

// MARK: - Expiry classification

@Suite("SignInExpiry.classify")
struct SignInExpiryClassifyTests {
    @Test("only a server rejection counts as expired")
    func rejectionsExpire() {
        #expect(SignInExpiry.classify(PackRatError.unauthorized) == .rejected)
        #expect(SignInExpiry.classify(PackRatError.httpError(statusCode: 401, message: "Unauthorized")) == .rejected)
    }

    @Test("being offline never expires the sign-in")
    func networkErrorsAreTransient() {
        #expect(SignInExpiry.classify(URLError(.notConnectedToInternet)) == .transient)
        #expect(SignInExpiry.classify(URLError(.timedOut)) == .transient)
        #expect(SignInExpiry.classify(PackRatError.networkError(URLError(.cannotFindHost))) == .transient)
    }

    @Test("a struggling server never expires the sign-in")
    func serverErrorsAreTransient() {
        for status in [500, 502, 503, 429, 408] {
            #expect(SignInExpiry.classify(PackRatError.httpError(statusCode: status, message: nil)) == .transient)
        }
    }

    @Test("other failures say nothing about the sign-in")
    func otherFailuresAreUnrelated() {
        #expect(SignInExpiry.classify(PackRatError.httpError(statusCode: 400, message: "Bad name")) == .unrelated)
        #expect(SignInExpiry.classify(PackRatError.httpError(statusCode: 403, message: nil)) == .unrelated)
        #expect(SignInExpiry.classify(PackRatError.notFound) == .unrelated)
    }

    @Test("a fresh createdAt marks a brand-new account")
    func newAccountWindow() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let formatter = ISO8601DateFormatter()
        let recent = formatter.string(from: now.addingTimeInterval(-60))
        let old = formatter.string(from: now.addingTimeInterval(-86_400))
        #expect(SignInExpiry.isNewAccount(createdAt: recent, now: now))
        #expect(!SignInExpiry.isNewAccount(createdAt: old, now: now))
        #expect(!SignInExpiry.isNewAccount(createdAt: nil, now: now))
        #expect(!SignInExpiry.isNewAccount(createdAt: "not a date", now: now))
    }
}

@Suite("ReauthCoordinator prompting")
@MainActor
struct ReauthPromptTests {
    @Test("one action prompts once, a new action prompts again")
    func oncePerAction() {
        let first = UUID()
        #expect(ReauthCoordinator.shouldPrompt(for: first, alreadyPrompted: []))
        #expect(!ReauthCoordinator.shouldPrompt(for: first, alreadyPrompted: [first]))
        #expect(ReauthCoordinator.shouldPrompt(for: UUID(), alreadyPrompted: [first]))
    }

    @Test("requests inside one action share its id")
    func actionIdPropagates() async {
        let ids = await UserAction.run { () -> [UUID?] in
            async let child = Task { UserAction.id }.value
            return [UserAction.id, await child]
        }
        #expect(ids[0] != nil)
        #expect(ids[0] == ids[1])
        #expect(UserAction.id == nil)
    }
}

// MARK: - Ownership

@Suite("AccountData ownership")
@MainActor
struct AccountOwnershipTests {
    private func makeContext() throws -> ModelContext {
        let container = try ModelContainer(
            for: PendingMutation.self, CachedPack.self, CachedTrip.self, CachedTripGoal.self, CachedTripStatsEntry.self,
            configurations: ModelConfiguration(isStoredInMemoryOnly: true)
        )
        return ModelContext(container)
    }

    private func write(_ context: ModelContext, _ entityId: String, owner: String?) {
        context.insert(PendingMutation(
            entityType: .pack,
            entityId: entityId,
            operation: .create,
            payload: OutboxService.encode(PackMutationPayload(
                name: entityId, description: nil, category: nil, isPublic: false
            )),
            ownerUserId: owner
        ))
    }

    private func owners(_ context: ModelContext) -> [String: String?] {
        let rows = (try? context.fetch(FetchDescriptor<PendingMutation>())) ?? []
        return Dictionary(uniqueKeysWithValues: rows.map { ($0.entityId, $0.ownerUserId) })
    }

    @Test("an account replays only its own writes")
    func replayIsScopedToOwner() throws {
        let context = try makeContext()
        write(context, "a-1", owner: "user-a")
        write(context, "b-1", owner: "user-b")
        write(context, "guest-1", owner: nil)
        try context.save()

        let replayable = OutboxService.replayable(owner: "user-b", now: Date(), in: context)

        // Never another account's writes, and never a guest's that were not handed over.
        #expect(replayable.map(\.entityId) == ["b-1"])
    }

    @Test("claiming guest data moves only guest rows")
    func claimGuestData() throws {
        let context = try makeContext()
        write(context, "a-1", owner: "user-a")
        write(context, "guest-1", owner: nil)
        context.insert(CachedPack(from: makeOwnershipPack(id: "guest-pack"), ownerUserId: nil))
        try context.save()

        try AccountData.claimGuestData(for: "user-b", in: context)

        #expect(owners(context) == ["a-1": "user-a", "guest-1": "user-b"])
        let pack = try #require((try? context.fetch(FetchDescriptor<CachedPack>()))?.first)
        #expect(pack.ownerUserId == "user-b")
        #expect(AccountData.guestItemCount(in: context) == 0)
    }

    @Test("keeping guest data separate leaves it out of the account")
    func guestDataStaysGuestUntilClaimed() throws {
        let context = try makeContext()
        write(context, "guest-1", owner: nil)
        context.insert(CachedPack(from: makeOwnershipPack(id: "guest-pack"), ownerUserId: nil))
        try context.save()

        #expect(AccountData.guestItemCount(in: context) == 2)
        #expect(OutboxService.replayable(owner: "user-a", now: Date(), in: context).isEmpty)
        #expect(AccountData.rows(CachedPack.self, owner: "user-a", in: context).isEmpty)
        #expect(AccountData.rows(CachedPack.self, owner: nil, in: context).count == 1)
    }

    @Test("a dormant account's data comes back when it signs in again")
    func dormantDataResumes() throws {
        let context = try makeContext()
        write(context, "a-1", owner: "user-a")
        context.insert(CachedPack(from: makeOwnershipPack(id: "a-pack"), ownerUserId: "user-a"))
        try context.save()

        // Account B is active: A's rows are invisible and never replayed.
        #expect(AccountData.rows(CachedPack.self, owner: "user-b", in: context).isEmpty)
        #expect(OutboxService.replayable(owner: "user-b", now: Date(), in: context).isEmpty)

        // A signs back in.
        #expect(AccountData.rows(CachedPack.self, owner: "user-a", in: context).map(\.id) == ["a-pack"])
        #expect(OutboxService.replayable(owner: "user-a", now: Date(), in: context).map(\.entityId) == ["a-1"])
        #expect(AccountData.pendingWriteCount(owner: "user-a", in: context) == 1)
    }

    @Test("rows from before ownership go to the account signed in at upgrade")
    func legacyRowsAdoptedOnce() throws {
        let context = try makeContext()
        let defaults = try #require(UserDefaults(suiteName: "AccountOwnershipTests-\(UUID().uuidString)"))
        write(context, "old-1", owner: nil)
        try context.save()

        AccountData.adoptLegacyRowsIfNeeded(owner: "user-a", in: context, defaults: defaults)
        #expect(owners(context) == ["old-1": "user-a"])

        // Runs once: later guest rows are not swept into the account.
        write(context, "guest-1", owner: nil)
        try context.save()
        AccountData.adoptLegacyRowsIfNeeded(owner: "user-a", in: context, defaults: defaults)
        #expect(owners(context)["guest-1"] == .some(nil))
    }

    @Test("on a guest device, rows from before ownership stay guest data")
    func legacyRowsOnGuestDevice() throws {
        let context = try makeContext()
        let defaults = try #require(UserDefaults(suiteName: "AccountOwnershipTests-\(UUID().uuidString)"))
        write(context, "old-1", owner: nil)
        try context.save()

        AccountData.adoptLegacyRowsIfNeeded(owner: nil, in: context, defaults: defaults)

        #expect(owners(context) == ["old-1": nil])
        #expect(defaults.bool(forKey: AccountData.legacyMigrationKey))
    }

    @Test("new rows are stamped with the current account by default")
    func newRowsTakeCurrentOwner() {
        // Read-only: the scope is process-wide and other suites run in parallel.
        let owner = AccountScope.currentOwnerId
        #expect(PendingMutation(entityType: .pack, entityId: "p", operation: .delete).ownerUserId == owner)
        #expect(CachedPack(from: makeOwnershipPack(id: "p")).ownerUserId == owner)
    }
}
