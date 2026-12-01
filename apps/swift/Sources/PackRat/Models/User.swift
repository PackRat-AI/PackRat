import Foundation

// MARK: - User extensions (struct defined in Generated.swift)

extension User {
    /// First and last name when set, else the account's full `name`, else the email.
    ///
    /// Accounts made by email sign-up carry only `name`; first and last stay
    /// empty, so reading those alone showed such accounts by email only.
    var displayName: String {
        let parts = [firstName, lastName].compactMap { $0?.trimmed.nilIfEmpty }
        if !parts.isEmpty { return parts.joined(separator: " ") }
        return name?.trimmed.nilIfEmpty ?? email
    }

    /// This user with `name` carried over from `previous` when this copy has
    /// none. `/api/user/profile` returns first and last name but not `name`, so
    /// a profile refresh would otherwise drop the name a sign-in returned.
    func keepingName(from previous: User?) -> User {
        guard name?.trimmed.nilIfEmpty == nil,
              let previous, previous.id == id,
              let kept = previous.name?.trimmed.nilIfEmpty
        else { return self }
        return User(
            id: id, email: email, name: kept, firstName: firstName, lastName: lastName,
            role: role, emailVerified: emailVerified, avatarUrl: avatarUrl,
            createdAt: createdAt, updatedAt: updatedAt
        )
    }

    /// Initials for the avatar fallback.
    ///
    /// Falls back to the email's first alphanumeric character when no name is
    /// set. Returning "" for a named-but-nameless account meant the avatar
    /// rendered an empty circle: callers write `initials ?? "?"`, and an empty
    /// string is not nil, so the `??` never fired. Every account has an email,
    /// so there is always one letter to show.
    var initials: String {
        let parts = [firstName, lastName].compactMap { $0?.trimmed.first.map(String.init) }
        if !parts.isEmpty { return parts.prefix(2).joined().uppercased() }
        let nameParts = (name ?? "").split(separator: " ").compactMap { $0.first.map(String.init) }
        if !nameParts.isEmpty { return nameParts.prefix(2).joined().uppercased() }
        if let first = email.first(where: { $0.isLetter || $0.isNumber }) {
            return String(first).uppercased()
        }
        return ""
    }

    var isAdmin: Bool { role == "ADMIN" }
}

// MARK: - Request Bodies

struct UpdateProfileRequest: Encodable {
    let firstName: String?
    let lastName: String?
    let email: String?
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
