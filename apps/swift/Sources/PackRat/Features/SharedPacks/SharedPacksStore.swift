import Foundation
import Observation
import OSLog

/// Shared packs state: the two lists on the Shared Packs screen, the invites
/// addressed to the user, and each pack's members. Member changes show at once
/// and roll back if the server refuses; sending an invite waits for the send.
@Observable
@MainActor
final class SharedPacksStore {
    static let shared = SharedPacksStore()

    private(set) var lists: [SharedPacksScope: [SharedPackCard]] = [:]
    private(set) var invites: [MyPackInvite]?
    private(set) var listErrors: [SharedPacksScope: String] = [:]
    private(set) var loadingScopes: Set<SharedPacksScope> = []
    private(set) var members: [String: PackMembers] = [:]
    /// Invites answered on this device. A list fetched while the answer was
    /// still on its way would otherwise bring them back.
    private var answeredInviteIds: Set<String> = []
    /// When each pack was last opened here, as a running count, so a list
    /// that left before the open can't bring back its unseen dot.
    private var viewCount = 0
    private var lastViewed: [String: Int] = [:]

    private let service: SharedPacksService
    private var loadedOwner: String?
    private let log = Logger(subsystem: "world.packrat", category: "sharedPacks")

    init(service: SharedPacksService = .shared) { self.service = service }

    /// Shared packs show only with the flag on and someone signed in.
    static var isAvailable: Bool {
        FeatureFlagStore.shared.isEnabled("enableSharedPacks") && KeychainService.shared.sessionToken != nil
    }

    /// Both lists together, or nil until both have loaded.
    var total: Int? {
        guard let withMe = lists[.withMe], let byMe = lists[.byMe] else { return nil }
        return withMe.count + byMe.count
    }

    /// Forgets everything held for a previous account.
    private func scopeToCurrentAccount() {
        let owner = AccountScope.currentOwnerId
        guard owner != loadedOwner else { return }
        loadedOwner = owner
        lists = [:]
        invites = nil
        answeredInviteIds = []
        lastViewed = [:]
        listErrors = [:]
        members = [:]
    }

    // MARK: Lists

    func load(_ scope: SharedPacksScope) async {
        scopeToCurrentAccount()
        guard Self.isAvailable else { return }
        let owner = loadedOwner
        let startedAt = viewCount
        loadingScopes.insert(scope)
        defer { loadingScopes.remove(scope) }
        do {
            let cards = try await service.list(scope: scope)
            guard isCurrentAccount(owner) else { return }
            lists[scope] = cards.map { card in
                (lastViewed[card.id] ?? 0) > startedAt ? card.markedSeen() : card
            }
            listErrors[scope] = nil
        } catch {
            // Leaving the screen mid-load cancels it; that is not a failure to show.
            if Self.isCancellation(error) { return }
            guard isCurrentAccount(owner) else { return }
            log.error("load \(scope.rawValue, privacy: .public) failed: \(String(describing: error), privacy: .public)")
            if lists[scope] == nil { listErrors[scope] = error.localizedDescription }
        }
    }

    /// False once a different account signed in while a request was out.
    private func isCurrentAccount(_ owner: String?) -> Bool {
        owner == loadedOwner && owner == AccountScope.currentOwnerId
    }

    static func isCancellation(_ error: Error) -> Bool {
        if error is CancellationError { return true }
        if let urlError = error as? URLError, urlError.code == .cancelled { return true }
        if case .networkError(let inner) = error as? PackRatError { return isCancellation(inner) }
        return false
    }

    func loadInvites() async {
        scopeToCurrentAccount()
        guard Self.isAvailable else { return }
        let owner = loadedOwner
        do {
            let fresh = try await service.myInvites()
            guard isCurrentAccount(owner) else { return }
            invites = fresh.filter { !answeredInviteIds.contains($0.id) }
        } catch {}
    }

    /// Loads both lists, for the profile count.
    func loadAll() async {
        async let withMe: Void = load(.withMe)
        async let byMe: Void = load(.byMe)
        _ = await (withMe, byMe)
    }

    /// Accepts an invite and returns the pack id to open.
    func accept(_ invite: MyPackInvite) async throws -> String {
        let packId = try await service.acceptInvite(invite.id)
        answeredInviteIds.insert(invite.id)
        invites?.removeAll { $0.id == invite.id }
        await load(.withMe)
        return packId
    }

    /// Removes the invite straight away; puts it back if the server refuses.
    func decline(_ invite: MyPackInvite) async throws {
        answeredInviteIds.insert(invite.id)
        invites?.removeAll { $0.id == invite.id }
        do {
            try await service.declineInvite(invite.id)
        } catch let error as SharedPackRequestError where error.code == .inviteNotFound {
            // Already answered or withdrawn: gone either way.
        } catch {
            answeredInviteIds.remove(invite.id)
            if !(invites ?? []).contains(where: { $0.id == invite.id }) {
                invites = (invites ?? []) + [invite]
            }
            throw error
        }
    }

    func join(token: String) async throws -> JoinedSharedPack {
        let joined = try await service.join(token: token)
        await load(.withMe)
        return joined
    }

    /// Clears a pack's unseen-changes dot when it is opened.
    func markViewed(_ packId: String) {
        viewCount += 1
        lastViewed[packId] = viewCount
        for scope in SharedPacksScope.allCases {
            // Copy out and write back whole: reading `lists` inside its own
            // in-place mutation is an exclusivity violation that aborts.
            guard var cards = lists[scope],
                  let index = cards.firstIndex(where: { $0.id == packId }),
                  cards[index].hasUnseenChanges else { continue }
            cards[index] = cards[index].markedSeen()
            lists[scope] = cards
        }
        Task { try? await service.markViewed(packId) }
    }

    // MARK: Members

    @discardableResult
    func loadMembers(of packId: String) async throws -> PackMembers {
        scopeToCurrentAccount()
        let owner = loadedOwner
        let fresh = try await service.members(of: packId)
        if isCurrentAccount(owner) { members[packId] = fresh }
        return fresh
    }

    /// Sends an invite and adds it to the pending list once the server has it.
    func invite(email: String, role: PackMemberRole, to packId: String) async throws -> CreatedPackInvite {
        let created = try await service.invite(email: email, role: role, to: packId)
        members[packId]?.pendingInvites.append(created.pending)
        await refreshByMe()
        return created
    }

    func cancelInvite(_ invite: PendingPackInvite, in packId: String) async throws {
        try await optimistically(packId) { $0.pendingInvites.removeAll { $0.id == invite.id } } send: {
            try await self.service.cancelInvite(invite.id, in: packId)
        }
    }

    func changeRole(of member: SharedPackMember, in packId: String, to role: PackMemberRole) async throws {
        try await optimistically(packId) { state in
            if let index = state.members.firstIndex(where: { $0.userId == member.userId }) {
                state.members[index].role = role
            }
        } send: {
            try await self.service.changeRole(of: member.userId, in: packId, to: role)
        }
    }

    func remove(_ member: SharedPackMember, from packId: String) async throws {
        try await optimistically(packId) { $0.members.removeAll { $0.userId == member.userId } } send: {
            try await self.service.remove(member.userId, from: packId)
        }
        await refreshByMe()
    }

    func setEditorsCanInvite(_ value: Bool, in packId: String) async throws {
        try await optimistically(packId) { $0.editorsCanInvite = value } send: {
            try await self.service.setEditorsCanInvite(value, in: packId)
        }
    }

    /// Creates the invite link, or makes a new one so the old stops working.
    func setInviteLink(for packId: String, role: PackMemberRole) async throws {
        let link = try await service.setInviteLink(for: packId, role: role)
        members[packId]?.inviteLink = link
    }

    func turnOffInviteLink(for packId: String) async throws {
        try await optimistically(packId) { $0.inviteLink = nil } send: {
            try await self.service.turnOffInviteLink(for: packId)
        }
    }

    /// Leaves a pack shared with the user.
    func leave(_ packId: String) async throws {
        guard let me = AccountScope.currentOwnerId else { return }
        try await service.remove(me, from: packId)
        members[packId] = nil
        lists[.withMe]?.removeAll { $0.id == packId }
    }

    /// Removes every member and cancels every invite.
    func stopSharing(_ packId: String) async throws {
        try await service.stopSharing(packId)
        members[packId]?.members = []
        members[packId]?.pendingInvites = []
        members[packId]?.inviteLink = nil
        lists[.byMe]?.removeAll { $0.id == packId }
    }

    /// Forgets a pack the user was removed from or that no longer exists.
    func forget(_ packId: String) {
        members[packId] = nil
        lists[.withMe]?.removeAll { $0.id == packId }
    }

    private func optimistically(
        _ packId: String,
        _ change: (inout PackMembers) -> Void,
        send: () async throws -> Void
    ) async throws {
        let previous = members[packId]
        if var updated = previous {
            change(&updated)
            members[packId] = updated
        }
        do {
            try await send()
        } catch {
            // Another change to this pack may have landed meanwhile; reload
            // rather than restore a snapshot that would undo it.
            if let fresh = try? await service.members(of: packId) {
                members[packId] = fresh
            } else {
                members[packId] = previous
            }
            throw error
        }
    }

    private func refreshByMe() async {
        guard lists[.byMe] != nil else { return }
        await load(.byMe)
    }
}

private extension SharedPackCard {
    func markedSeen() -> SharedPackCard {
        SharedPackCard(
            id: id, name: name, category: category, image: image, owner: owner, members: members,
            memberCount: memberCount, itemCount: itemCount, totalWeight: totalWeight, updatedAt: updatedAt,
            lastChangedBy: lastChangedBy, hasUnseenChanges: false, myRole: myRole
        )
    }
}
