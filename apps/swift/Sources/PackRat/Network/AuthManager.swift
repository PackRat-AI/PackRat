import AuthenticationServices
import Foundation
import Observation
import Sentry
import SwiftData
import GoogleSignIn
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

@Observable
final class AuthManager {
    var currentUser: User?
    var isGuest = false

    /// Set when a guest leaves guest mode to do something that needs an
    /// account, so the auth flow can open on sign-in rather than the welcome
    /// screen. Someone who tapped "Sign In to Subscribe" has already made that
    /// choice; showing them the welcome screen again asks it twice.
    var wantsSignInDirectly = false
    var isRestoringSession = false
    var isAuthenticated: Bool { currentUser != nil }
    var canUseApp: Bool { isAuthenticated || isGuest }

    private let apiClient: APIClient
    private let skippedLoginKey = "skipped_login"

    init(apiClient: APIClient = .shared) {
        self.apiClient = apiClient
        // Honor --reset-auth from XCUITest launch arguments so each test run
        // starts at the login screen.
        if ProcessInfo.processInfo.arguments.contains("--reset-auth") {
            KeychainService.shared.clearTokens()
            UserDefaults.standard.removeObject(forKey: "current_user")
            UserDefaults.standard.removeObject(forKey: skippedLoginKey)
        }
        // Accepts an environment variable as well as the launch argument. Every
        // other E2E control here already honours both, and some simulator
        // drivers can set the environment but not forward launch arguments.
        // Still gated on `e2eLoginSeedAllowed`, so this opens no new door.
        if ProcessInfo.processInfo.arguments.contains("--seed-e2e-auth")
            || ProcessInfo.processInfo.environment["PACKRAT_E2E_SEED_AUTH"] == "1",
           Self.e2eLoginSeedAllowed {
            seedE2EAuthenticatedUser()
            return
        }
        loadStoredUser()
        restoreStoredSessionIfNeeded()
    }

    // MARK: - Auth Actions

    /// Signs in via Better Auth's email/password endpoint.
    /// The session token is captured by `APIClient` from the `set-auth-token`
    /// response header; we also stash it from the JSON body as a belt-and-
    /// braces guarantee for tests / mock transports.
    func login(email: String, password: String) async throws {
        if seedE2ELoginIfAllowed(email: email, password: password) {
            await MainActor.run {
                finishSeededE2ELogin()
            }
            return
        }

        struct LoginBody: Encodable { let email: String; let password: String }
        struct LoginResponse: Decodable {
            let token: String?
            let user: User
        }

        let endpoint = Endpoint(
            .post,
            "/api/auth/sign-in/email",
            body: LoginBody(email: email, password: password),
            requiresAuth: false
        )
        let response: LoginResponse = try await sendSignIn(endpoint, path: "sign-in/email")

        if let token = response.token, !token.isEmpty {
            KeychainService.shared.saveSessionToken(token)
        }
        await MainActor.run { currentUser = response.user }
        persistUser(response.user)
        SentryConfig.setUser(id: response.user.id, email: response.user.email)
        verifySessionPersisted(path: "sign-in/email")
    }

    func continueWithoutLogin() {
        KeychainService.shared.clearTokens()
        UserDefaults.standard.set(true, forKey: skippedLoginKey)
        currentUser = nil
        isGuest = true
        SentryConfig.clearUser()
    }

    func loginWithSocialIDToken(
        provider: SocialProvider,
        token: String,
        firstName: String? = nil,
        lastName: String? = nil,
        email: String? = nil
    ) async throws {
        struct SocialBody: Encodable {
            struct IDToken: Encodable {
                struct ProviderUser: Encodable {
                    struct Name: Encodable {
                        let firstName: String?
                        let lastName: String?
                    }

                    let name: Name?
                    let email: String?
                }

                let token: String
                let user: ProviderUser?
            }

            let provider: String
            let idToken: IDToken
        }
        struct SocialResponse: Decodable {
            let token: String?
            let user: User
        }

        let providerUser: SocialBody.IDToken.ProviderUser?
        if firstName != nil || lastName != nil || email != nil {
            providerUser = SocialBody.IDToken.ProviderUser(
                name: .init(firstName: firstName, lastName: lastName),
                email: email
            )
        } else {
            providerUser = nil
        }

        let endpoint = Endpoint(
            .post,
            "/api/auth/sign-in/social",
            body: SocialBody(
                provider: provider.rawValue,
                idToken: .init(token: token, user: providerUser)
            ),
            requiresAuth: false
        )
        let response: SocialResponse = try await sendSignIn(endpoint, path: "sign-in/social/\(provider.rawValue)")

        if let token = response.token, !token.isEmpty {
            KeychainService.shared.saveSessionToken(token)
        }
        UserDefaults.standard.removeObject(forKey: skippedLoginKey)
        await MainActor.run {
            isGuest = false
            currentUser = response.user
        }
        persistUser(response.user)
        SentryConfig.setUser(id: response.user.id, email: response.user.email)
        verifySessionPersisted(path: "sign-in/social")
    }

    @MainActor
    func loginWithApple(credential: ASAuthorizationAppleIDCredential) async throws {
        guard let data = credential.identityToken,
              let token = String(data: data, encoding: .utf8),
              !token.isEmpty
        else {
            throw PackRatError.httpError(statusCode: 400, message: "Apple didn't finish signing you in. Try again.")
        }

        try await loginWithSocialIDToken(
            provider: .apple,
            token: token,
            firstName: credential.fullName?.givenName,
            lastName: credential.fullName?.familyName,
            email: credential.email
        )
    }

    @MainActor
    func loginWithGoogle() async throws {
        guard let clientID = Bundle.main.object(forInfoDictionaryKey: "GOOGLE_IOS_CLIENT_ID") as? String,
              !clientID.isEmpty
        else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in isn't available right now.")
        }
        #if os(iOS)
        guard let presenting = UIApplication.shared.firstKeyWindow?.rootViewController else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in couldn't open. Try again.")
        }
        #elseif os(macOS)
        guard let presenting = NSApplication.shared.keyWindow ?? NSApplication.shared.mainWindow else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in couldn't open. Try again.")
        }
        #endif

        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
        let result: GIDSignInResult
        do {
            result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenting)
        } catch let error as NSError where error.domain == kGIDSignInErrorDomain
            && error.code == GIDSignInError.canceled.rawValue {
            throw CancellationError()
        }
        guard let token = result.user.idToken?.tokenString, !token.isEmpty else {
            throw PackRatError.httpError(statusCode: 400, message: "Google didn't finish signing you in. Try again.")
        }
        try await loginWithSocialIDToken(provider: .google, token: token)
    }

    /// Creates a new account via Better Auth's email/password sign-up.
    /// Better Auth requires a `name` field; we synthesize it from
    /// firstName + lastName and also pass each piece through the
    /// `additionalFields` config exposed by `auth.config.ts`.
    /// `requireEmailVerification` is `false`, so this returns a session
    /// immediately and the user is signed in.
    func register(email: String, password: String, firstName: String, lastName: String) async throws {
        struct RegisterBody: Encodable {
            let email: String
            let password: String
            let name: String
            let firstName: String
            let lastName: String
        }
        struct RegisterResponse: Decodable {
            let token: String?
            let user: User
        }

        let combinedName = [firstName, lastName]
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
        // Fallback so Better Auth's name field is never empty — it's required.
        let name = combinedName.isEmpty ? email : combinedName

        let endpoint = Endpoint(
            .post,
            "/api/auth/sign-up/email",
            body: RegisterBody(
                email: email,
                password: password,
                name: name,
                firstName: firstName,
                lastName: lastName
            ),
            requiresAuth: false
        )
        let response: RegisterResponse = try await sendSignIn(endpoint, path: "sign-up/email")

        if let token = response.token, !token.isEmpty {
            KeychainService.shared.saveSessionToken(token)
        }
        await MainActor.run { currentUser = response.user }
        persistUser(response.user)
        SentryConfig.setUser(id: response.user.id, email: response.user.email)
        verifySessionPersisted(path: "sign-up/email")
    }

    func requestPasswordReset(email: String) async throws {
        struct ResetRequestBody: Encodable { let email: String }
        struct ResetResponse: Decodable {
            let success: Bool
            let message: String
        }

        let endpoint = Endpoint(
            .post,
            "/api/password-reset/request",
            body: ResetRequestBody(email: email),
            requiresAuth: false
        )
        _ = try await apiClient.send(endpoint, as: ResetResponse.self)
    }

    func resetPassword(email: String, code: String, newPassword: String) async throws {
        struct ResetVerifyBody: Encodable {
            let email: String
            let code: String
            let newPassword: String
        }
        struct ResetResponse: Decodable {
            let success: Bool
            let message: String
        }

        let endpoint = Endpoint(
            .post,
            "/api/password-reset/verify",
            body: ResetVerifyBody(email: email, code: code, newPassword: newPassword),
            requiresAuth: false
        )
        _ = try await apiClient.send(endpoint, as: ResetResponse.self)
    }

    /// Signs out via Better Auth. We ignore failures so a stale/expired
    /// session token still clears local state.
    func logout() async throws {
        if KeychainService.shared.sessionToken != nil {
            let endpoint = Endpoint(.post, "/api/auth/sign-out")
            try? await apiClient.sendDiscarding(endpoint)
        }
        await MainActor.run { signOut() }
    }

    func refreshProfile() async throws {
        struct ProfileResponse: Decodable { let user: User? }
        let endpoint = Endpoint(.get, "/api/user/profile")

        // Profile endpoint may return user directly or wrapped
        if let wrapped = try? await apiClient.send(endpoint, as: ProfileResponse.self), let user = wrapped.user {
            await MainActor.run { currentUser = user }
            persistUser(user)
        } else {
            let user: User = try await apiClient.send(endpoint)
            await MainActor.run { currentUser = user }
            persistUser(user)
        }
    }

    /// Leaves guest mode straight into the sign-in screen.
    ///
    /// For flows where the person has already said they want an account —
    /// subscribing, for instance — so the welcome screen does not re-ask.
    func signOutForSignIn() {
        wantsSignInDirectly = true
        // The point of this flow is to carry a guest's work into a new account,
        // so anything queued offline has to outlive the transition. Stated
        // explicitly rather than relying on the guest check inside `signOut`,
        // since the intent is this flow's, not a side effect of who is calling.
        signOut(discardsPendingWrites: false)
    }

    /// Clears the local session.
    ///
    /// `discardsPendingWrites` decides the fate of the outbox, which has no user
    /// column and so cannot tell one account's queued writes from another's:
    ///
    /// - `true` (the default) for a deliberate sign-out by a signed-in user. Their
    ///   unsent writes are theirs alone, and leaving them queued would replay them
    ///   into the *next* account to sign in on this device.
    /// - `false` when no signed-in user's writes are at stake, or when the person
    ///   never chose to leave: a guest exiting guest mode still needs the packs
    ///   they made offline so signing in can upload them, and an expired session
    ///   is not consent to destroy work that never reached the server.
    func signOut(discardsPendingWrites: Bool = true) {
        // Read before the flags are cleared: a guest has no account to own the
        // queue, so their writes always survive to be claimed on sign-in.
        let discardsOutbox = discardsPendingWrites && !isGuest

        KeychainService.shared.clearTokens()
        UserDefaults.standard.removeObject(forKey: "current_user")
        UserDefaults.standard.removeObject(forKey: skippedLoginKey)
        isGuest = false
        currentUser = nil
        SentryConfig.clearUser()
        // `signOut` is reachable from non-main contexts (see `MainActor.run`
        // callers), while the SwiftData container is main-actor isolated.
        Task { @MainActor in Self.purgeCachedUserContent(discardsPendingWrites: discardsOutbox) }
    }

    /// Drops the SwiftData mirror of the signed-out user's packs and trips, and —
    /// when the sign-out was theirs to make — the writes they never got to send.
    ///
    /// `CachedPack`/`CachedTrip` are keyed only by server id with no user column,
    /// and the view models seed themselves from that cache before the network
    /// responds. Left in place, the next user to sign in on this device sees the
    /// previous user's packs and trips flash up first.
    ///
    /// `PendingMutation` has the same missing-user-column problem with worse
    /// consequences: `OutboxService.flush` replays the queue against whatever
    /// session token is present, so one account's unsent writes would be uploaded
    /// into the next account to sign in here. Callers that pass
    /// `discardsPendingWrites: false` keep the queue precisely because the writes
    /// still belong to someone — see `signOut(discardsPendingWrites:)`.
    @MainActor
    private static func purgeCachedUserContent(discardsPendingWrites: Bool) {
        let context = PersistenceController.shared.container.mainContext
        // Contacts and check-ins belong to the account; never leave another
        // user's emergency contacts or location history on the device.
        SafetyCheckInStore.shared.reset()
        do {
            try purgeCachedUserContent(in: context, discardsPendingWrites: discardsPendingWrites)
            if discardsPendingWrites {
                OutboxService.shared.refreshCounts(context)
            }
        } catch {
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "auth", key: "feature")
                scope.setTag(value: "purgeCachedUserContent", key: "action")
            }
        }
    }

    /// The deletion itself, against a caller-supplied context.
    ///
    /// Split from the singleton lookup above so the rules about what survives a
    /// sign-out can be tested against an in-memory store.
    @MainActor
    static func purgeCachedUserContent(
        in context: ModelContext,
        discardsPendingWrites: Bool
    ) throws {
        try context.delete(model: CachedPack.self)
        try context.delete(model: CachedTrip.self)
        try context.delete(model: CachedTripGoal.self)
        try context.delete(model: CachedTripStatsEntry.self)
        // Stats settings follow the account; the next user starts undecided.
        UserDefaults.standard.removeObject(forKey: TripGoalsViewModel.settingsDefaultsKey)
        if discardsPendingWrites {
            try context.delete(model: PendingMutation.self)
        }
        try context.save()
    }

    /// Android-style "Clear Data": wipes *everything* the app stores locally —
    /// Keychain auth, the entire UserDefaults suite (session, preferences,
    /// flags), and the URL/image caches — then resets auth state so the app
    /// returns to the auth gate. The user is fully signed out, not just reset.
    func clearAllData() {
        KeychainService.shared.clearTokens()

        // Wipe the whole persistent domain rather than enumerating keys, so
        // nothing (prefs, feature toggles, cached user) survives.
        if let bundleID = Bundle.main.bundleIdentifier {
            UserDefaults.standard.removePersistentDomain(forName: bundleID)
        }

        URLCache.shared.removeAllCachedResponses()
        Task { @MainActor in SafetyCheckInStore.shared.reset() }

        isGuest = false
        currentUser = nil
        SentryConfig.clearUser()
    }

    // MARK: - Persistence

    private func persistUser(_ user: User) {
        if let data = try? JSONEncoder().encode(user) {
            UserDefaults.standard.set(data, forKey: "current_user")
        }
    }

    /// Sends a sign-in or sign-up request and reports failures the user could
    /// not have caused. Wrong credentials and other 4xx answers are the user's
    /// to fix and stay out of Sentry; timeouts and other transport errors are
    /// already reported by `APIClient`. What is left (5xx, 429, a response we
    /// could not decode) means sign-in is broken for this person.
    private func sendSignIn<T: Decodable>(_ endpoint: Endpoint, path: String) async throws -> T {
        do {
            return try await apiClient.send(endpoint)
        } catch {
            reportSignInFailure(error, path: path)
            throw error
        }
    }

    private func reportSignInFailure(_ error: Error, path: String) {
        if error is URLError || error is CancellationError { return }
        if case let PackRatError.httpError(statusCode, _) = error,
           (400...499).contains(statusCode), statusCode != 429 { return }
        if case PackRatError.unauthorized = error { return }
        if case PackRatError.notFound = error { return }
        SentrySDK.capture(error: error) { scope in
            scope.setTag(value: "auth", key: "subsystem")
            scope.setTag(value: path, key: "auth_path")
            if case let PackRatError.httpError(statusCode, _) = error {
                scope.setExtra(value: statusCode, key: "httpStatus")
            }
        }
    }

    /// Reports a sign-in that produced a user but no session token.
    ///
    /// Every sign-in path guards `if let token`, and `APIClient` also captures
    /// the `set-auth-token` header, so a missing token used to be silent: the
    /// user record persisted, no session did, and the next launch showed the
    /// authwall as if the session had simply expired. If neither source
    /// supplied one, say so loudly at the moment it happens.
    private func verifySessionPersisted(path: String) {
        guard KeychainService.shared.sessionToken == nil else { return }
        let message = "Sign-in via \(path) stored no session token — the next launch will show the authwall"
        print("[Auth] \(message)")
        SentrySDK.capture(message: message) { scope in
            scope.setLevel(.error)
            scope.setTag(value: "auth", key: "subsystem")
            scope.setContext(value: ["path": path], key: "auth")
        }
    }

    private func loadStoredUser() {
        guard KeychainService.shared.sessionToken != nil,
              let data = UserDefaults.standard.data(forKey: "current_user"),
              let user = try? JSONDecoder().decode(User.self, from: data)
        else {
            isGuest = UserDefaults.standard.bool(forKey: skippedLoginKey)
            return
        }
        currentUser = user
        isGuest = false
        SentryConfig.setUser(id: user.id, email: user.email)
    }

    private func restoreStoredSessionIfNeeded() {
        guard currentUser == nil,
              !isGuest,
              KeychainService.shared.sessionToken != nil
        else {
            return
        }

        isRestoringSession = true
        Task {
            do {
                try await refreshProfile()
            } catch PackRatError.unauthorized {
                await MainActor.run {
                    // The session expired rather than the user choosing to leave.
                    // Their queued writes are still theirs and still unsent, so
                    // they survive to replay once the account signs back in.
                    signOut(discardsPendingWrites: false)
                }
            } catch {
                // Preserve the token for transient network failures. The app
                // can still recover on the next launch or explicit refresh.
            }
            await MainActor.run {
                isRestoringSession = false
            }
        }
    }

    private func seedE2EAuthenticatedUser() {
        let environment = ProcessInfo.processInfo.environment
        let email = environment["PACKRAT_E2E_EMAIL"] ?? "e2e@packrat.test"
        let user = User(
            id: environment["PACKRAT_E2E_USER_ID"] ?? "00000000-0000-4000-8000-000000000001",
            email: email,
            name: environment["PACKRAT_E2E_NAME"] ?? "E2E User",
            firstName: environment["PACKRAT_E2E_FIRST_NAME"] ?? "E2E",
            lastName: environment["PACKRAT_E2E_LAST_NAME"] ?? "User",
            role: environment["PACKRAT_E2E_ROLE"] ?? "user",
            emailVerified: true,
            avatarUrl: nil,
            createdAt: nil,
            updatedAt: nil
        )

        let sessionToken = environment["PACKRAT_E2E_SESSION_TOKEN"]
            .flatMap { $0.isEmpty ? nil : $0 }
            ?? "packrat-e2e-session"
        KeychainService.shared.saveSessionToken(sessionToken)
        persistUser(user)
        isGuest = false
        currentUser = user
        SentryConfig.setUser(id: user.id, email: user.email)
    }

    private func seedE2ELoginIfAllowed(email: String, password: String) -> Bool {
        let environment = ProcessInfo.processInfo.environment
        guard ProcessInfo.processInfo.arguments.contains("--allow-e2e-login-seed"),
              Self.e2eLoginSeedAllowed,
              let expectedEmail = environment["PACKRAT_E2E_EMAIL"],
              let expectedPassword = environment["PACKRAT_E2E_PASSWORD"],
              email.caseInsensitiveCompare(expectedEmail) == .orderedSame,
              password == expectedPassword
        else {
            return false
        }

        return true
    }

    private func finishSeededE2ELogin() {
        seedE2EAuthenticatedUser()
    }

    private static var e2eLoginSeedAllowed: Bool {
        let value = ProcessInfo.processInfo.environment["PACKRAT_E2E_ALLOW_LOGIN_SEED"] ?? ""
        return value == "1" || value.caseInsensitiveCompare("true") == .orderedSame
    }
}

enum SocialProvider: String {
    case apple
    case google
}

#if os(iOS)
private extension UIApplication {
    var firstKeyWindow: UIWindow? {
        connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
    }
}
#endif
