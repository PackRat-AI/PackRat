import Foundation
import Sentry

/// Shared packs: `/api/shared-packs/*` and `/api/packs/:packId/{members,invites,invite-link,sharing,viewed}`.
/// Every call throws `SharedPackRequestError` for a server refusal so screens can
/// word it by its code. Refusals are expected answers and are not reported.
final class SharedPacksService: Sendable {
    static let shared = SharedPacksService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    // MARK: Lists and invites

    func list(scope: SharedPacksScope) async throws -> [SharedPackCard] {
        try await request("listSharedPacks", Endpoint(.get, "/api/shared-packs", query: ["scope": scope.rawValue]))
    }

    func myInvites() async throws -> [MyPackInvite] {
        try await request("listMyInvites", Endpoint(.get, "/api/shared-packs/invites"))
    }

    func acceptInvite(_ inviteId: String) async throws -> String {
        struct Accepted: Decodable { let packId: String }
        let accepted: Accepted = try await request(
            "acceptInvite", Endpoint(.post, "/api/shared-packs/invites/\(inviteId)/accept"))
        return accepted.packId
    }

    func declineInvite(_ inviteId: String) async throws {
        try await requestDiscarding("declineInvite", Endpoint(.post, "/api/shared-packs/invites/\(inviteId)/decline"))
    }

    func join(token: String) async throws -> JoinedSharedPack {
        struct Body: Encodable { let token: String }
        return try await request("joinSharedPack", Endpoint(.post, "/api/shared-packs/join", body: Body(token: token)))
    }

    // MARK: One pack's sharing

    func members(of packId: String) async throws -> PackMembers {
        try await request("getMembers", Endpoint(.get, "/api/packs/\(packId)/members"))
    }

    func invite(email: String, role: PackMemberRole, to packId: String) async throws -> CreatedPackInvite {
        struct Body: Encodable { let email: String; let role: PackMemberRole }
        return try await request(
            "createInvite", Endpoint(.post, "/api/packs/\(packId)/invites", body: Body(email: email, role: role)))
    }

    func cancelInvite(_ inviteId: String, in packId: String) async throws {
        try await requestDiscarding("cancelInvite", Endpoint(.delete, "/api/packs/\(packId)/invites/\(inviteId)"))
    }

    /// Creates the link, or makes a new one (the old stops working), with the given role.
    func setInviteLink(for packId: String, role: PackMemberRole) async throws -> PackInviteLink {
        struct Body: Encodable { let role: PackMemberRole }
        return try await request(
            "setInviteLink", Endpoint(.put, "/api/packs/\(packId)/invite-link", body: Body(role: role)))
    }

    func turnOffInviteLink(for packId: String) async throws {
        try await requestDiscarding("turnOffInviteLink", Endpoint(.delete, "/api/packs/\(packId)/invite-link"))
    }

    func changeRole(of userId: String, in packId: String, to role: PackMemberRole) async throws {
        struct Body: Encodable { let role: PackMemberRole }
        try await requestDiscarding(
            "changeRole", Endpoint(.patch, "/api/packs/\(packId)/members/\(userId)", body: Body(role: role)))
    }

    /// Removes a member, or — with the signed-in user's own id — leaves the pack.
    func remove(_ userId: String, from packId: String) async throws {
        try await requestDiscarding("removeMember", Endpoint(.delete, "/api/packs/\(packId)/members/\(userId)"))
    }

    func setEditorsCanInvite(_ value: Bool, in packId: String) async throws {
        struct Body: Encodable { let editorsCanInvite: Bool }
        try await requestDiscarding(
            "updateSharing", Endpoint(.patch, "/api/packs/\(packId)/sharing", body: Body(editorsCanInvite: value)))
    }

    func stopSharing(_ packId: String) async throws {
        try await requestDiscarding("stopSharing", Endpoint(.delete, "/api/packs/\(packId)/sharing"))
    }

    /// Clears the unseen-changes dot for this pack.
    func markViewed(_ packId: String) async throws {
        try await requestDiscarding("markViewed", Endpoint(.post, "/api/packs/\(packId)/viewed"))
    }

    // MARK: Transport

    private func request<T: Decodable>(_ action: String, _ endpoint: Endpoint) async throws -> T {
        let data = try await send(action, endpoint)
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            report(error, action: action, path: endpoint.path, status: nil, code: nil)
            throw PackRatError.decodingError(error)
        }
    }

    private func requestDiscarding(_ action: String, _ endpoint: Endpoint) async throws {
        _ = try await send(action, endpoint)
    }

    private func send(_ action: String, _ endpoint: Endpoint) async throws -> Data {
        let crumb = Breadcrumb(level: .info, category: "sharedPacks")
        crumb.message = action
        SentrySDK.addBreadcrumb(crumb)
        let result = try await api.sendReturningStatus(endpoint)
        guard !(200...299).contains(result.status) else { return result.data }
        let body = try? JSONDecoder().decode(APIErrorBody.self, from: result.data)
        let error = SharedPackRequestError(
            status: result.status,
            code: body?.code.flatMap(SharedPackErrorCode.init(rawValue:)),
            serverMessage: body?.displayMessage
        )
        if !error.isRefusal {
            report(error, action: action, path: endpoint.path, status: result.status, code: body?.code)
        }
        throw error
    }

    private func report(_ error: Error, action: String, path: String, status: Int?, code: String?) {
        SentrySDK.capture(error: error) { scope in
            scope.setTag(value: "sharedPacks", key: "feature")
            scope.setTag(value: action, key: "action")
            scope.setExtras(["path": path, "httpStatus": status as Any, "errorCode": code as Any])
        }
    }
}
