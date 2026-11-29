import Foundation
import Observation
import SwiftUI

/// What a failed request says about the account's sign-in.
enum SignInFailureKind: Equatable {
    /// The server turned the sign-in down. The only answer that counts as expired.
    case rejected
    /// No answer, or an answer about the server rather than the account:
    /// offline, timeouts, 5xx, rate limiting. Never treated as expired.
    case transient
    /// Anything else — a bad request, a missing record. Not about sign-in.
    case unrelated
}

enum SignInExpiry {
    /// Classifies a request failure. Only a definitive rejection expires the
    /// sign-in; being offline or a struggling server never does.
    static func classify(_ error: Error) -> SignInFailureKind {
        switch error {
        case PackRatError.unauthorized:
            return .rejected
        case PackRatError.httpError(let statusCode, _):
            if statusCode == 401 { return .rejected }
            if statusCode >= 500 || statusCode == 429 || statusCode == 408 { return .transient }
            return .unrelated
        case PackRatError.networkError:
            return .transient
        default:
            if error is URLError || FriendlyErrorPresentation.isConnectivityError(error) {
                return .transient
            }
            return .unrelated
        }
    }

    /// Whether an account created at `createdAt` counts as brand new at `now`.
    ///
    /// Better Auth's social sign-in creates the account on first use and does
    /// not say whether it did, so a fresh `createdAt` is the signal.
    static func isNewAccount(createdAt: String?, now: Date = Date(), window: TimeInterval = 10 * 60) -> Bool {
        guard let created = createdAt?.toDate() else { return false }
        return now.timeIntervalSince(created) < window && created <= now.addingTimeInterval(60)
    }
}

/// Marks the work a person started by tapping something, so a sign-in rejection
/// during it can ask them to sign in — once for that action — while background
/// refreshes stay silent.
enum UserAction {
    @TaskLocal static var id: UUID?

    /// Runs `operation` as one user-initiated action. Task-local, so requests
    /// made by child tasks count as the same action.
    static func run<T>(_ operation: () async throws -> T) async rethrows -> T {
        try await $id.withValue(UUID()) { try await operation() }
    }

    /// `Task { … }` for work a person started with a tap, toggle, swipe or
    /// submit. Background work keeps using a plain `Task`.
    @MainActor
    @discardableResult
    static func start(_ operation: @escaping @MainActor () async -> Void) -> Task<Void, Never> {
        Task { @MainActor in await run { await operation() } }
    }
}

extension View {
    /// `.refreshable` whose pull counts as one user action, so a rejected
    /// sign-in during it opens the sign-in sheet once.
    func userRefreshable(action: @escaping @Sendable () async -> Void) -> some View {
        refreshable { await UserAction.run { await action() } }
    }
}

/// Decides when to show the sign-in sheet after the server turns the sign-in
/// down, and holds its presentation state for the root view.
@Observable
@MainActor
final class ReauthCoordinator {
    static let shared = ReauthCoordinator()

    /// Drives the root `.sheet`.
    var isPresenting = false

    /// Set by `AuthManager.init`. Weak so tests can make throwaway managers.
    @ObservationIgnored weak var authManager: AuthManager?

    /// Actions that already showed the sheet, so the second, third and fourth
    /// request inside one tap do not re-open it after it is dismissed.
    @ObservationIgnored private var promptedActions = Set<UUID>()

    /// Called by `APIClient` when an authenticated request draws a 401.
    ///
    /// - Parameters:
    ///   - sentToken: The bearer token the rejected request carried, if any.
    ///   - action: The user action the request ran under, if any.
    func signInRejected(sentToken: String?, action: UUID?) {
        guard let authManager, authManager.isAuthenticated else { return }
        authManager.markSignInExpired(rejectedToken: sentToken, reason: "serverRejected")
        guard authManager.isSignInExpired, let action else { return }
        guard Self.shouldPrompt(for: action, alreadyPrompted: promptedActions) else { return }
        promptedActions.insert(action)
        isPresenting = true
    }

    /// Opens the sheet from an explicit "Sign In" control.
    func present() {
        isPresenting = true
    }

    /// Clears per-action memory once the account is signed back in.
    func signInRestored() {
        promptedActions.removeAll()
        isPresenting = false
    }

    static func shouldPrompt(for action: UUID, alreadyPrompted: Set<UUID>) -> Bool {
        !alreadyPrompted.contains(action)
    }
}
