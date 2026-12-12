import Foundation

// Wire types for shared packs. Mirrors `packages/schemas/src/sharedPacks.ts`;
// see docs/features/shared-packs.md for the behaviour.

enum PackRole: String, Codable, Sendable, CaseIterable {
    case owner, editor, viewer

    var label: String {
        switch self {
        case .owner: return "Owner"
        case .editor: return "Editor"
        case .viewer: return "Viewer"
        }
    }
}

/// A role an owner can give someone: everyone but the owner is one of these.
enum PackMemberRole: String, Codable, Sendable, CaseIterable, Identifiable {
    case editor, viewer

    var id: String { rawValue }

    var label: String {
        switch self {
        case .editor: return "Editor"
        case .viewer: return "Viewer"
        }
    }

    var summary: String {
        switch self {
        case .editor: return "Can add, change and remove items."
        case .viewer: return "Can see the pack and pack it for themselves."
        }
    }

    var asPackRole: PackRole {
        switch self {
        case .editor: return .editor
        case .viewer: return .viewer
        }
    }
}

enum SharedPacksScope: String, Sendable, CaseIterable, Identifiable {
    case withMe = "with-me"
    case byMe = "by-me"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .withMe: return "Shared with Me"
        case .byMe: return "Shared by Me"
        }
    }
}

struct SharedPackPerson: Codable, Hashable, Sendable, Identifiable {
    let userId: String
    let name: String
    let avatarUrl: String?

    var id: String { userId }
}

struct SharedPackMember: Codable, Hashable, Sendable, Identifiable {
    let userId: String
    let name: String
    let avatarUrl: String?
    var role: PackMemberRole

    var id: String { userId }
    var person: SharedPackPerson { SharedPackPerson(userId: userId, name: name, avatarUrl: avatarUrl) }
}

struct SharedPackCard: Codable, Identifiable, Sendable {
    struct ChangedBy: Codable, Hashable, Sendable {
        let userId: String
        let name: String
    }

    let id: String
    let name: String
    let category: String
    let image: String?
    let owner: SharedPackPerson
    let members: [SharedPackMember]
    let memberCount: Int
    let itemCount: Int
    /// Grams.
    let totalWeight: Double
    let updatedAt: String
    let lastChangedBy: ChangedBy?
    let hasUnseenChanges: Bool
    let myRole: PackRole
}

/// An invite addressed to the signed-in user.
struct MyPackInvite: Codable, Identifiable, Sendable {
    struct InvitedPack: Codable, Sendable {
        let id: String
        let name: String
        let itemCount: Int
    }

    let id: String
    let role: PackMemberRole
    let createdAt: String
    let pack: InvitedPack
    let invitedBy: SharedPackPerson
}

/// An invite as the owner sees it in the members sheet.
struct PendingPackInvite: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let email: String
    let role: PackMemberRole
    let createdAt: String
}

struct PackInviteLink: Codable, Hashable, Sendable {
    let url: String
    let role: PackMemberRole
}

struct PackMembers: Codable, Sendable {
    var owner: SharedPackPerson
    var members: [SharedPackMember]
    var pendingInvites: [PendingPackInvite]
    var inviteLink: PackInviteLink?
    var editorsCanInvite: Bool
    var myRole: PackRole

    /// Everyone in the pack, owner first.
    var everyone: [SharedPackPerson] { [owner] + members.map(\.person) }
    var isShared: Bool { !members.isEmpty || !pendingInvites.isEmpty || inviteLink != nil }
    var permissions: SharedPackPermissions {
        SharedPackPermissions(myRole: myRole, editorsCanInvite: editorsCanInvite)
    }
}

struct CreatedPackInvite: Codable, Sendable {
    let id: String
    let email: String
    let role: PackMemberRole
    let createdAt: String
    let hasAccount: Bool

    var pending: PendingPackInvite { PendingPackInvite(id: id, email: email, role: role, createdAt: createdAt) }
}

struct JoinedSharedPack: Codable, Sendable {
    let packId: String
    let role: PackRole
}

/// What a person may do in a pack's sharing, from their role.
struct SharedPackPermissions: Equatable, Sendable {
    let canInvite: Bool
    let canManageMembers: Bool
    let canManageLink: Bool
    let canChangeSettings: Bool
    let canStopSharing: Bool
    let canLeave: Bool
    let canEditItems: Bool

    init(myRole: PackRole?, editorsCanInvite: Bool) {
        let isOwner = myRole == .owner
        let isEditor = myRole == .editor
        canInvite = isOwner || (isEditor && editorsCanInvite)
        canManageMembers = isOwner
        canManageLink = isOwner
        canChangeSettings = isOwner
        canStopSharing = isOwner
        canLeave = isEditor || myRole == .viewer
        canEditItems = isOwner || isEditor
    }
}

// MARK: - Errors

/// Refusal codes the shared-packs API answers with in `{ error, code }`.
enum SharedPackErrorCode: String, Sendable {
    case packNotFound = "PACK_NOT_FOUND"
    case ownerOnly = "OWNER_ONLY"
    case cannotInvite = "CANNOT_INVITE"
    case cannotInviteSelf = "CANNOT_INVITE_SELF"
    case alreadyOwner = "ALREADY_OWNER"
    case alreadyMember = "ALREADY_MEMBER"
    case alreadyInvited = "ALREADY_INVITED"
    case inviteNotFound = "INVITE_NOT_FOUND"
    case joinLinkNotFound = "JOIN_LINK_NOT_FOUND"
    case memberNotFound = "MEMBER_NOT_FOUND"
    case ownerCannotLeave = "OWNER_CANNOT_LEAVE"
    case featureEarlyAccess = "FEATURE_EARLY_ACCESS"
}

struct SharedPackRequestError: LocalizedError {
    let status: Int
    let code: SharedPackErrorCode?
    let serverMessage: String?

    /// A coded 4xx is an expected answer, not a fault worth reporting.
    var isRefusal: Bool { code != nil && (400..<500).contains(status) }

    var errorDescription: String? {
        switch code {
        case .packNotFound: return "This pack was deleted or is no longer shared with you."
        case .ownerOnly: return "Only the pack's owner can do that."
        case .cannotInvite: return "You can't invite people to this pack."
        case .cannotInviteSelf: return "You can't invite yourself to your own pack."
        case .alreadyOwner: return "That person owns this pack."
        case .alreadyMember: return "That person is already in this pack."
        case .alreadyInvited: return "That person already has an invite to this pack."
        case .inviteNotFound: return "This invite is no longer available."
        case .joinLinkNotFound: return "This invite link no longer works. Ask the person who shared it to send you a new one."
        case .memberNotFound: return "That person is no longer in this pack."
        case .ownerCannotLeave: return "As the owner, you can stop sharing this pack instead of leaving it."
        case .featureEarlyAccess: return "Shared packs are in early access for Pro members."
        case nil: return serverMessage ?? "That didn't work. Check your connection and try again."
        }
    }
}

// MARK: - Formatting

enum SharedPackFormat {
    /// One or two initials for an avatar without a photo.
    static func initials(_ name: String) -> String {
        let words = name.split(whereSeparator: \.isWhitespace)
        guard let first = words.first?.first else { return "?" }
        if words.count > 1, let last = words.last?.first {
            return "\(first)\(last)".uppercased()
        }
        return String(first).uppercased()
    }

    static func firstName(_ name: String) -> String {
        name.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? name
    }

    /// The first `max` people and how many more, for an overlapping avatar row.
    /// The "+N" bubble takes the last slot, so a full row never shows "+1".
    static func avatarStack<T>(_ people: [T], max: Int, total: Int? = nil) -> (visible: [T], overflow: Int) {
        let limit = Swift.max(0, max)
        let count = Swift.max(people.count, total ?? 0)
        if count <= limit { return (people, 0) }
        let shown = Swift.min(people.count, Swift.max(0, limit - 1))
        return (Array(people.prefix(shown)), count - shown)
    }

    /// Normalises an email the way the API does, or nil when it cannot be an address.
    static func inviteEmail(_ input: String) -> String? {
        let email = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !email.isEmpty, email.count <= 320 else { return nil }
        return email.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil ? email : nil
    }

    /// "You" for the signed-in user, otherwise the person's first name.
    static func who(userId: String, name: String, myUserId: String?) -> String {
        if let myUserId, userId == myUserId { return "you" }
        return firstName(name)
    }
}
