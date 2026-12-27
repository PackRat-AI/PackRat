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

/// How an account signed in on this device, so re-authentication can offer the
/// same method first.
enum SignInMethod: String, Codable, Sendable {
    case apple
    case google
    case email
}

/// The result of a sign-in exchange with the API, before it is applied.
struct SignInResult {
    let user: User
    let token: String?
    let method: SignInMethod
    let isNewAccount: Bool
    var appleUserID: String?
}

/// What an email sign-up came back with.
enum RegistrationOutcome: Equatable {
    case signedIn
    /// No session yet: a code was emailed to this address.
    case verificationRequired(email: String)
}

/// Thrown when re-authentication locked to one account came back as another.
/// Nothing has been applied; the caller asks before switching.
struct SignInAccountMismatch: Error {
    let result: SignInResult
}

/// A guest's packs and trips waiting on a choice after signing into an
/// existing account: add them to it, or keep them separate on this device.
struct GuestDataDecision: Identifiable, Equatable {
    let id = UUID()
    let itemCount: Int
    let accountEmail: String
}

@Observable
final class AuthManager {
    private(set) var currentUser: User?
    var isGuest = false

    /// The server turned this account's sign-in down. The account stays signed
    /// in on this device and everything local keeps working; sync waits and
    /// features that need the server ask to sign in again.
    private(set) var isSignInExpired = false

    /// The method this account last signed in with on this device.
    private(set) var signInMethod: SignInMethod?

    /// Non-nil while a guest who signed into an existing account decides what
    /// happens to their on-device data.
    var guestDataDecision: GuestDataDecision?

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
    private let currentUserKey = "current_user"
    static let signInMethodKey = "auth_sign_in_method"
    static let appleUserIDKey = "auth_apple_user_id"
    /// Set when a guest leaves guest mode, so the next sign-in knows the guest's
    /// data is the one in play.
    static let guestHandoffKey = "auth_guest_handoff"
    @ObservationIgnored private var appleRevocationObserver: NSObjectProtocol?

    init(apiClient: APIClient = .shared) {
        self.apiClient = apiClient
        // Honor --reset-auth from XCUITest launch arguments so each test run
        // starts at the login screen.
        if ProcessInfo.processInfo.arguments.contains("--reset-auth") {
            KeychainService.shared.clearTokens()
            UserDefaults.standard.removeObject(forKey: currentUserKey)
            UserDefaults.standard.removeObject(forKey: skippedLoginKey)
            UserDefaults.standard.removeObject(forKey: AccountScope.ownerDefaultsKey)
        }
        Task { @MainActor [weak self] in ReauthCoordinator.shared.authManager = self }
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
        adoptLegacyRows()
        restoreStoredSessionIfNeeded()
        checkAppleCredentialState()
        observeAppleCredentialRevocation()
        #if os(iOS)
        if isSignInExpired {
            Task { @MainActor in await self.attemptSilentRestore() }
        }
        #endif
    }

    deinit {
        if let appleRevocationObserver {
            NotificationCenter.default.removeObserver(appleRevocationObserver)
        }
    }

    // MARK: - Auth Actions

    /// Signs in via Better Auth's email/password endpoint.
    /// The session token is captured by `APIClient` from the `set-auth-token`
    /// response header; we also stash it from the JSON body as a belt-and-
    /// braces guarantee for tests / mock transports.
    /// - Parameter expectedUserId: Set when re-authenticating a known account.
    ///   A different account coming back throws `SignInAccountMismatch` instead
    ///   of switching.
    func login(email: String, password: String, expecting expectedUserId: String? = nil) async throws {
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

        let result = SignInResult(
            user: response.user,
            token: Self.sessionToken(from: response.token),
            method: .email,
            isNewAccount: false
        )
        try await MainActor.run { try commitSignIn(result, expecting: expectedUserId) }
        verifySessionPersisted(path: "sign-in/email")
    }

    func continueWithoutLogin() {
        KeychainService.shared.clearTokens()
        UserDefaults.standard.removeObject(forKey: currentUserKey)
        UserDefaults.standard.set(true, forKey: skippedLoginKey)
        UserDefaults.standard.removeObject(forKey: Self.guestHandoffKey)
        setUser(nil)
        isSignInExpired = false
        isGuest = true
        SentryConfig.clearUser()
    }

    func loginWithSocialIDToken(
        provider: SocialProvider,
        token: String,
        firstName: String? = nil,
        lastName: String? = nil,
        email: String? = nil,
        appleUserID: String? = nil,
        expecting expectedUserId: String? = nil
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

        let result = SignInResult(
            user: response.user,
            token: Self.sessionToken(from: response.token),
            method: provider == .apple ? .apple : .google,
            isNewAccount: SignInExpiry.isNewAccount(createdAt: response.user.createdAt),
            appleUserID: appleUserID
        )
        try await MainActor.run { try commitSignIn(result, expecting: expectedUserId) }
        verifySessionPersisted(path: "sign-in/social")
    }

    @MainActor
    func loginWithApple(
        credential: ASAuthorizationAppleIDCredential,
        expecting expectedUserId: String? = nil
    ) async throws {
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
            email: credential.email,
            appleUserID: credential.user,
            expecting: expectedUserId
        )
    }

    @MainActor
    func loginWithGoogle(expecting expectedUserId: String? = nil) async throws {
        try configureGoogle()
        #if os(iOS)
        // Presented from the topmost controller so it also works over the
        // re-authentication sheet.
        guard let presenting = UIApplication.shared.firstKeyWindow?.rootViewController?.topmostPresented else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in couldn't open. Try again.")
        }
        #elseif os(macOS)
        guard let presenting = NSApplication.shared.keyWindow ?? NSApplication.shared.mainWindow else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in couldn't open. Try again.")
        }
        #endif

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
        try await loginWithSocialIDToken(provider: .google, token: token, expecting: expectedUserId)
    }

    @MainActor
    private func configureGoogle() throws {
        guard let clientID = Bundle.main.object(forInfoDictionaryKey: "GOOGLE_IOS_CLIENT_ID") as? String,
              !clientID.isEmpty
        else {
            throw PackRatError.httpError(statusCode: 500, message: "Google sign-in isn't available right now.")
        }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
    }

    /// Signs a Google account back in without any UI, when Google still holds
    /// its sign-in on this device. Locked to the expired account: a different
    /// Google account is never adopted silently.
    @MainActor
    @discardableResult
    func attemptSilentRestore() async -> Bool {
        guard isSignInExpired,
              signInMethod == .google,
              let expected = currentUser?.id,
              NetworkMonitor.shared.isConnected,
              GIDSignIn.sharedInstance.hasPreviousSignIn()
        else { return false }

        AuthTelemetry.breadcrumb("Silent Google restore started")
        do {
            try configureGoogle()
            let restored = try await GIDSignIn.sharedInstance.restorePreviousSignIn()
            // Google ID tokens last an hour; make sure the API gets a live one.
            let refreshed = try await restored.refreshTokensIfNeeded()
            guard let token = refreshed.idToken?.tokenString, !token.isEmpty else { return false }
            try await loginWithSocialIDToken(provider: .google, token: token, expecting: expected)
            AuthTelemetry.breadcrumb("Silent Google restore succeeded")
            return true
        } catch let mismatch as SignInAccountMismatch {
            AuthTelemetry.breadcrumb("Silent Google restore found a different account")
            await endUnkeptSignIn(mismatch.result)
            return false
        } catch {
            // Google having nothing to restore, or being offline, is expected.
            if SignInExpiry.classify(error) != .transient, (error as NSError).domain != kGIDSignInErrorDomain {
                AuthTelemetry.capture(error, action: "silentGoogleRestore")
            }
            return false
        }
    }

    /// Creates a new account via Better Auth's email/password sign-up.
    /// Better Auth requires a `name` field; we synthesize it from
    /// firstName + lastName and also pass each piece through the
    /// `additionalFields` config exposed by `auth.config.ts`.
    /// Email sign-ups must verify their address, so the server answers with no
    /// session and emails a six-digit code; finish with `verifyEmail`.
    @discardableResult
    func register(email: String, password: String, firstName: String, lastName: String) async throws -> RegistrationOutcome {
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

        guard let token = response.token, !token.isEmpty else {
            AuthTelemetry.breadcrumb("Sign-up awaiting email verification")
            return .verificationRequired(email: email)
        }
        let result = SignInResult(
            user: response.user,
            token: token,
            method: .email,
            isNewAccount: true
        )
        try await MainActor.run { try commitSignIn(result, expecting: nil) }
        verifySessionPersisted(path: "sign-up/email")
        return .signedIn
    }

    /// Finishes an email sign-up with the six-digit code. The server signs the
    /// account in on a correct code.
    func verifyEmail(email: String, code: String) async throws {
        struct VerifyBody: Encodable { let email: String; let otp: String }
        struct VerifyResponse: Decodable {
            let token: String?
            let user: User
        }

        let endpoint = Endpoint(
            .post,
            "/api/auth/email-otp/verify-email",
            body: VerifyBody(email: email, otp: code),
            requiresAuth: false
        )
        let response: VerifyResponse = try await sendSignIn(endpoint, path: "email-otp/verify-email")

        let result = SignInResult(
            user: response.user,
            token: Self.sessionToken(from: response.token),
            method: .email,
            isNewAccount: true
        )
        try await MainActor.run { try commitSignIn(result, expecting: nil) }
        verifySessionPersisted(path: "email-otp/verify-email")
    }

    /// Emails a fresh verification code; the previous one stops working.
    func resendVerificationCode(email: String) async throws {
        struct ResendBody: Encodable { let email: String; let type: String }
        struct ResendResponse: Decodable { let success: Bool? }

        let endpoint = Endpoint(
            .post,
            "/api/auth/email-otp/send-verification-otp",
            body: ResendBody(email: email, type: "email-verification"),
            requiresAuth: false
        )
        let _: ResendResponse = try await sendSignIn(endpoint, path: "email-otp/send-verification-otp")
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
        // An expired sign-in has no token to end on the server.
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
        let fetched: User
        if let wrapped = try? await apiClient.send(endpoint, as: ProfileResponse.self), let user = wrapped.user {
            fetched = user
        } else {
            fetched = try await apiClient.send(endpoint)
        }
        let user = await MainActor.run { () -> User in
            let user = fetched.keepingName(from: currentUser)
            setUser(user)
            return user
        }
        persistUser(user)
    }

    /// Leaves guest mode straight into the sign-in screen.
    ///
    /// For flows where the person has already said they want an account —
    /// subscribing, for instance — so the welcome screen does not re-ask.
    func signOutForSignIn() {
        wantsSignInDirectly = true
        // The point of this flow is to carry a guest's work into an account, so
        // anything queued offline has to outlive the transition.
        signOut(discardsPendingWrites: false)
    }

    /// Leaves an account whose sign-in expired to sign in with another one.
    ///
    /// The account's cached packs and trips and its unsynced changes stay on
    /// this device, out of sight and never uploaded anywhere else, until it
    /// signs back in.
    @MainActor
    func switchAccount() {
        AuthTelemetry.breadcrumb("Switching account", data: ["expired": isSignInExpired])
        wantsSignInDirectly = true
        signOut(discardsPendingWrites: false)
    }

    /// Clears the local sign-in.
    ///
    /// Local data is owned per account (see `AccountScope`), so this only decides
    /// the fate of the signed-out account's own rows:
    ///
    /// - `true` (the default) for a deliberate sign-out by a signed-in user. Their
    ///   cached packs and trips and their unsent writes are deleted from this
    ///   device. Other accounts' and the guest's rows are untouched.
    /// - `false` when the person never chose to leave their data: a guest exiting
    ///   guest mode keeps the work they made so signing in can upload it, and
    ///   switching away from an expired account keeps that account's data
    ///   dormant until it signs back in.
    func signOut(discardsPendingWrites: Bool = true) {
        // Read before the state is cleared.
        let wasGuest = isGuest
        let owner = currentUser?.id
        let purgesOwnerData = discardsPendingWrites && !wasGuest && owner != nil

        KeychainService.shared.clearTokens()
        UserDefaults.standard.removeObject(forKey: currentUserKey)
        UserDefaults.standard.removeObject(forKey: skippedLoginKey)
        UserDefaults.standard.removeObject(forKey: Self.signInMethodKey)
        UserDefaults.standard.removeObject(forKey: Self.appleUserIDKey)
        if wasGuest {
            UserDefaults.standard.set(true, forKey: Self.guestHandoffKey)
        }
        isGuest = false
        isSignInExpired = false
        signInMethod = nil
        guestDataDecision = nil
        setUser(nil)
        SentryConfig.clearUser()
        // `signOut` is reachable from non-main contexts (see `MainActor.run`
        // callers), while the SwiftData container is main-actor isolated.
        Task { @MainActor in
            ReauthCoordinator.shared.signInRestored()
            Self.purgeCachedUserContent(owner: owner, discardsOwnerData: purgesOwnerData)
        }
    }

    /// Drops what the signed-out account kept on this device, when the sign-out
    /// was theirs to make, and recounts the outbox for whoever is next.
    @MainActor
    private static func purgeCachedUserContent(owner: String?, discardsOwnerData: Bool) {
        let context = PersistenceController.shared.container.mainContext
        // Contacts and check-ins belong to the account: deleted with a
        // deliberate sign-out, otherwise kept dormant for its return.
        if discardsOwnerData {
            SafetyCheckInStore.shared.discard(owner: owner)
        }
        SafetyCheckInStore.shared.switchAccount(to: AccountScope.currentOwnerId)
        do {
            try purgeCachedUserContent(owner: owner, discardsOwnerData: discardsOwnerData, in: context)
        } catch {
            AuthTelemetry.capture(error, action: "purgeCachedUserContent")
        }
        OutboxService.shared.refreshCounts(context)
    }

    /// The deletion itself, against a caller-supplied context, so the rules about
    /// what survives a sign-out can be tested against an in-memory store.
    @MainActor
    static func purgeCachedUserContent(
        owner: String?,
        discardsOwnerData: Bool,
        in context: ModelContext
    ) throws {
        guard discardsOwnerData, let owner else { return }
        try AccountData.purge(owner: owner, includingOutbox: true, in: context)
        // Stats settings follow the account; the next user starts undecided.
        UserDefaults.standard.removeObject(forKey: TripGoalsViewModel.settingsDefaultsKey)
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
        isSignInExpired = false
        signInMethod = nil
        setUser(nil)
        SentryConfig.clearUser()
    }

    // MARK: - Sign-in lifecycle

    /// Applies a sign-in exchange.
    ///
    /// - Parameter expectedUserId: When re-authenticating a known account, the
    ///   id it must come back as. Anything else throws `SignInAccountMismatch`
    ///   with nothing applied, and the other account's token is not kept.
    @MainActor
    func commitSignIn(_ result: SignInResult, expecting expectedUserId: String?) throws {
        if let expectedUserId, result.user.id != expectedUserId {
            // `APIClient` stores the token from the response header on its own,
            // so the other account's token is already in the Keychain. The
            // expected account had none (it expired), so clearing restores it.
            KeychainService.shared.clearTokens()
            throw SignInAccountMismatch(result: result)
        }

        let previousOwner = currentUser?.id
        let cameFromGuest = isGuest || UserDefaults.standard.bool(forKey: Self.guestHandoffKey)

        if let token = result.token {
            KeychainService.shared.saveSessionToken(token)
        }
        UserDefaults.standard.removeObject(forKey: skippedLoginKey)
        UserDefaults.standard.removeObject(forKey: Self.guestHandoffKey)
        UserDefaults.standard.set(result.method.rawValue, forKey: Self.signInMethodKey)
        if let appleUserID = result.appleUserID {
            UserDefaults.standard.set(appleUserID, forKey: Self.appleUserIDKey)
        } else if result.method != .apple {
            UserDefaults.standard.removeObject(forKey: Self.appleUserIDKey)
        }
        isGuest = false
        isSignInExpired = false
        signInMethod = result.method
        setUser(result.user)
        persistUser(result.user)
        SentryConfig.setUser(id: result.user.id, email: result.user.email)

        // Loads this account's contacts and check-ins; any other account's stay
        // dormant on the device.
        SafetyCheckInStore.shared.switchAccount(to: result.user.id)
        if let previousOwner, previousOwner != result.user.id {
            AuthTelemetry.breadcrumb("Signed in as a different account")
        } else if previousOwner == result.user.id {
            AuthTelemetry.breadcrumb("Signed back in to the same account")
        }

        let context = PersistenceController.shared.container.mainContext
        if cameFromGuest {
            resolveGuestData(isNewAccount: result.isNewAccount, accountEmail: result.user.email, in: context)
        }
        ReauthCoordinator.shared.signInRestored()
        OutboxService.shared.refreshCounts(context)
        Task { @MainActor in await OutboxService.shared.flush(context: context) }
    }

    /// Ends a sign-in for another account that this device is not keeping —
    /// the person declined to switch, or a silent restore found someone else.
    /// Best-effort: the local copy is already gone either way.
    func endUnkeptSignIn(_ result: SignInResult) async {
        guard let token = result.token else { return }
        AuthTelemetry.breadcrumb("Ending a sign-in this device is not keeping")
        do {
            try await apiClient.sendDiscarding(Endpoint(.post, "/api/auth/sign-out"), usingToken: token)
        } catch is CancellationError {
            return
        } catch {
            AuthTelemetry.capture(error, action: "endUnkeptSignIn")
        }
    }

    /// Guest data goes straight into a brand-new account. Signing into an
    /// existing account asks first, since it may already hold other packs.
    @MainActor
    private func resolveGuestData(isNewAccount: Bool, accountEmail: String, in context: ModelContext) {
        let count = AccountData.guestItemCount(in: context)
        guard count > 0, let owner = currentUser?.id else { return }
        if isNewAccount {
            claimGuestData(owner: owner, in: context)
        } else {
            guestDataDecision = GuestDataDecision(itemCount: count, accountEmail: accountEmail)
        }
    }

    /// Adds the guest's on-device packs, trips and queued changes to the
    /// signed-in account and starts uploading them.
    @MainActor
    func addGuestDataToAccount() {
        guestDataDecision = nil
        guard let owner = currentUser?.id else { return }
        let context = PersistenceController.shared.container.mainContext
        claimGuestData(owner: owner, in: context)
        OutboxService.shared.refreshCounts(context)
        Task { @MainActor in await OutboxService.shared.flush(context: context) }
    }

    /// Leaves the guest's data on this device as guest data, out of this
    /// account. It shows again in guest mode.
    @MainActor
    func keepGuestDataSeparate() {
        guestDataDecision = nil
        AuthTelemetry.breadcrumb("Guest data kept separate")
    }

    @MainActor
    private func claimGuestData(owner: String, in context: ModelContext) {
        do {
            try AccountData.claimGuestData(for: owner, in: context)
            AuthTelemetry.breadcrumb("Guest data added to account")
            NotificationCenter.default.post(name: .accountDataChanged, object: nil)
        } catch {
            AuthTelemetry.capture(error, action: "claimGuestData")
        }
    }

    /// Records that the server turned this account's sign-in down.
    ///
    /// Keeps the account, its cached data and its queued changes; drops only
    /// the rejected token, which pauses sync. Never signs the person out.
    ///
    /// - Parameters:
    ///   - rejectedToken: The token the rejected request carried. A rejection
    ///     of an older token than the one now stored (a request that started
    ///     before a fresh sign-in) is ignored. `nil` with a stored token is
    ///     ignored too, unless `force` is set.
    ///   - force: For rejections that come from outside the API, such as Apple
    ///     reporting the Apple ID credential revoked.
    @MainActor
    func markSignInExpired(rejectedToken: String?, reason: String, force: Bool = false) {
        guard currentUser != nil, !isGuest, !isSignInExpired else { return }
        if !force {
            let stored = KeychainService.shared.sessionToken
            guard stored == nil || stored == rejectedToken else { return }
        }
        KeychainService.shared.clearTokens()
        isSignInExpired = true
        AuthTelemetry.breadcrumb("Sign-in expired", data: ["reason": reason])
        #if os(iOS)
        Task { @MainActor in await self.attemptSilentRestore() }
        #endif
    }

    /// Sign in with Apple can be revoked from Settings without the API knowing
    /// yet. Apple's answer is definitive, so a revoked credential counts as an
    /// expired sign-in. Any other answer, including an error, keeps the account.
    private func checkAppleCredentialState() {
        guard currentUser != nil,
              signInMethod == .apple,
              let appleUserID = UserDefaults.standard.string(forKey: Self.appleUserIDKey)
        else { return }
        ASAuthorizationAppleIDProvider().getCredentialState(forUserID: appleUserID) { [weak self] state, _ in
            guard state == .revoked else { return }
            Task { @MainActor in
                self?.markSignInExpired(rejectedToken: nil, reason: "appleCredentialRevoked", force: true)
            }
        }
    }

    private func observeAppleCredentialRevocation() {
        appleRevocationObserver = NotificationCenter.default.addObserver(
            forName: ASAuthorizationAppleIDProvider.credentialRevokedNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.checkAppleCredentialState() }
        }
    }

    /// Stamps rows written before ownership existed, once, with the account
    /// signed in at the time.
    private func adoptLegacyRows() {
        let owner = isGuest ? nil : currentUser?.id
        Task { @MainActor in
            SafetyCheckInStore.shared.switchAccount(to: owner)
            let context = PersistenceController.shared.container.mainContext
            AccountData.adoptLegacyRowsIfNeeded(owner: owner, in: context)
            OutboxService.shared.refreshCounts(context)
        }
    }

    private func setUser(_ user: User?) {
        currentUser = user
        AccountScope.currentOwnerId = user?.id
    }

    private static func sessionToken(from body: String?) -> String? {
        if let body, !body.isEmpty { return body }
        // `APIClient` captures the `set-auth-token` header itself.
        return KeychainService.shared.sessionToken
    }

    // MARK: - Persistence

    private func persistUser(_ user: User) {
        if let data = try? JSONEncoder().encode(user) {
            UserDefaults.standard.set(data, forKey: currentUserKey)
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
        if case PackRatError.auth = error { return }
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
        signInMethod = UserDefaults.standard.string(forKey: Self.signInMethodKey).flatMap(SignInMethod.init)
        guard let data = UserDefaults.standard.data(forKey: currentUserKey),
              let user = try? JSONDecoder().decode(User.self, from: data)
        else {
            isGuest = UserDefaults.standard.bool(forKey: skippedLoginKey)
            setUser(nil)
            return
        }
        setUser(user)
        isGuest = false
        // A remembered account with no token is one whose sign-in the server
        // turned down. It stays signed in here; sync waits for re-auth.
        isSignInExpired = KeychainService.shared.sessionToken == nil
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
        isSignInExpired = false
        setUser(user)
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

extension Notification.Name {
    /// Posted when the current account's on-device data changes hands, such as
    /// a guest's packs being added to it, so lists reload from the cache.
    static let accountDataChanged = Notification.Name("PackRatAccountDataChanged")
}

#if os(iOS)
private extension UIViewController {
    var topmostPresented: UIViewController {
        presentedViewController?.topmostPresented ?? self
    }
}

private extension UIApplication {
    var firstKeyWindow: UIWindow? {
        connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first { $0.isKeyWindow }
    }
}
#endif
