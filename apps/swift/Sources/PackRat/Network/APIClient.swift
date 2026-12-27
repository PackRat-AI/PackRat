import Foundation
import Sentry

actor APIClient {
    static let shared = APIClient()

    private let session: URLSession

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        self.session = URLSession(configuration: config)
    }

    // xcconfig files treat // as a comment, so full URLs can't be stored there.
    // We store an environment name (PACKRAT_ENV) in xcconfig → Info.plist instead,
    // and map that to a URL here. UserDefaults lets you override at runtime via Preferences.
    //
    // `local` points at the default `wrangler dev -e=dev` port (8787). The
    // orchestrator pipeline boots a parallel wrangler on 8791 to avoid
    // colliding with a developer's own wrangler — use `dev-local` to target it.
    static let environments: [String: String] = [
        "local":      "http://localhost:8787",
        "dev-local":  "http://localhost:8791",
        "dev":        "https://api-dev.packratai.com",
        "production": "https://api.packratai.com",
    ]

    /// Public R2 bucket URL for user-uploaded images (avatars, pack photos), per
    /// `PACKRAT_ENV`. Production has its own bucket; local/dev-local/dev share the
    /// dev bucket. Matches `EXPO_PUBLIC_R2_PUBLIC_URL` per EAS environment
    /// (`eas env:list production|preview|development` in apps/expo).
    static let r2PublicURLs: [String: String] = [
        "local":      "https://pub-c3852b07b730407889986338ca3ef0e5.r2.dev",
        "dev-local":  "https://pub-c3852b07b730407889986338ca3ef0e5.r2.dev",
        "dev":        "https://pub-c3852b07b730407889986338ca3ef0e5.r2.dev",
        "production": "https://pub-f2a42eb361574f2194b90161912acf3d.r2.dev",
    ]

    static var r2PublicURL: String {
        r2PublicURLs[environmentName ?? ""] ?? r2PublicURLs["dev"]!
    }

    /// Resolves a possibly-relative R2 object key to a fetchable absolute URL.
    /// Server-stored image fields (e.g. `avatarUrl`) may be a bare R2 key or
    /// already-absolute URL (OAuth-provided avatars). Mirrors Expo's
    /// `buildPackTemplateItemImageUrl`.
    static func resolvedImageURL(_ value: String?) -> URL? {
        guard let value, !value.isEmpty else { return nil }
        if value.hasPrefix("http") { return URL(string: value) }
        // Photos of a report still waiting to send live on the device.
        if value.hasPrefix("file:") { return URL(string: value) }
        return URL(string: "\(r2PublicURL)/\(value)")
    }

    /// The build-time environment name from `PACKRAT_ENV` (xcconfig → Info.plist).
    /// `nil` if unset.
    static var environmentName: String? {
        Bundle.main.object(forInfoDictionaryKey: "PACKRAT_ENV") as? String
    }

    /// True for local/dev/staging builds — anything that is not the production
    /// release. Used to gate developer-only UI (API server override, clear app
    /// data) so those controls never ship to end users. Debug builds always
    /// qualify; release builds only if their `PACKRAT_ENV` is not `production`
    /// (the Staging config ships a `release` build pointed at the dev API).
    static var isNonProduction: Bool {
        #if DEBUG
        return true
        #else
        return environmentName != "production"
        #endif
    }

    static var resolvedBaseURL: URL {
        if let override = ProcessInfo.processInfo.environment["E2E_API_BASE_URL"],
           !override.isEmpty,
           let url = URL(string: override) { return url }
        // Honor the user-facing API server override only in non-production
        // builds. The override UI is gated the same way (see PreferencesView),
        // but gate the read too so a stale/injected value can never repoint a
        // production app at another backend.
        if isNonProduction,
           let override = UserDefaults.standard.string(forKey: "apiBaseURL"),
           !override.isEmpty,
           let url = URL(string: override) { return url }
        if let env = Bundle.main.object(forInfoDictionaryKey: "PACKRAT_ENV") as? String,
           let urlString = Self.environments[env],
           let url = URL(string: urlString) { return url }
        #if DEBUG
        return URL(string: "http://localhost:8787")!
        #else
        return URL(string: "https://api.packratai.com")!
        #endif
    }

    private var baseURL: URL { Self.resolvedBaseURL }

    // MARK: - Public

    func send<T: Decodable>(_ endpoint: some APIEndpoint, as _: T.Type = T.self) async throws -> T {
        let token = KeychainService.shared.sessionToken
        let request = try buildRequest(endpoint, sessionToken: token)
        return try await execute(request, as: T.self, auth: .init(endpoint, sentToken: token))
    }

    /// Sends and hands back the status and body even when the server refuses,
    /// for routes whose error bodies carry a machine code the caller acts on.
    /// A rejected sign-in still goes through the usual 401 handling. Only
    /// reads retry: replaying a change the server already made would report
    /// it as refused.
    func sendReturningStatus(_ endpoint: some APIEndpoint) async throws -> (status: Int, data: Data) {
        let token = KeychainService.shared.sessionToken
        let request = try buildRequest(endpoint, sessionToken: token)
        let isRead = (request.httpMethod ?? "GET").uppercased() == "GET"
        let (data, response) = try await dataWithTransientRetry(for: request, attempts: isRead ? 2 : 1)
        captureSessionTokenIfPresent(response)
        guard let http = response as? HTTPURLResponse else { throw PackRatError.unknown }
        if http.statusCode == 401 {
            try await validate(response, data: data, auth: .init(endpoint, sentToken: token))
        }
        return (http.statusCode, data)
    }

    func sendData(_ endpoint: some APIEndpoint) async throws -> Data {
        let token = KeychainService.shared.sessionToken
        let request = try buildRequest(endpoint, sessionToken: token)
        let (data, response) = try await dataWithTransientRetry(for: request)
        captureSessionTokenIfPresent(response)
        try await validate(response, data: data, auth: .init(endpoint, sentToken: token))
        return data
    }

    /// Sends with a specific bearer token instead of the stored one — for ending
    /// a sign-in this device is not keeping.
    func sendDiscarding(_ endpoint: some APIEndpoint, usingToken token: String) async throws {
        let request = try buildRequest(endpoint, sessionToken: token)
        let (data, response) = try await dataWithTransientRetry(for: request)
        try validateStatus(response, data: data)
    }

    func sendDiscarding(_ endpoint: some APIEndpoint) async throws {
        let token = KeychainService.shared.sessionToken
        let request = try buildRequest(endpoint, sessionToken: token)
        let (data, response) = try await dataWithTransientRetry(for: request)
        captureSessionTokenIfPresent(response)
        try await validate(response, data: data, auth: .init(endpoint, sentToken: token))
    }

    func stream(_ endpoint: some APIEndpoint) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            Task {
                do {
                    let token = KeychainService.shared.sessionToken
                    let request = try self.buildRequest(endpoint, sessionToken: token)
                    let (bytes, response) = try await self.session.bytes(for: request)
                    if let http = response as? HTTPURLResponse, http.statusCode == 401, endpoint.requiresAuth {
                        await Self.reportSignInRejected(sentToken: token)
                        continuation.finish(throwing: PackRatError.unauthorized)
                        return
                    }
                    guard let http = response as? HTTPURLResponse,
                          (200...299).contains(http.statusCode)
                    else {
                        continuation.finish(throwing: PackRatError.unknown)
                        return
                    }
                    for try await line in bytes.lines {
                        let trimmed = line.trimmingCharacters(in: .whitespaces)
                        guard !trimmed.isEmpty else { continue }
                        if trimmed.hasPrefix("data: ") {
                            let payload = String(trimmed.dropFirst(6))
                            if payload == "[DONE]" { break }
                            continuation.yield(payload)
                        } else {
                            // Vercel AI SDK UI Message Stream (plain lines, no SSE wrapper)
                            continuation.yield(trimmed)
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
        }
    }

    /// Opens an authenticated WebSocket to an API path (e.g. a post's live
    /// comment channel). Same base URL, headers and session token as `send`.
    func webSocket(_ path: String) throws -> URLSessionWebSocketTask {
        var request = try buildRequest(Endpoint(.get, path), sessionToken: KeychainService.shared.sessionToken)
        guard let url = request.url,
              var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else { throw PackRatError.unknown }
        components.scheme = components.scheme == "https" ? "wss" : "ws"
        request.url = components.url
        return session.webSocketTask(with: request)
    }

    // MARK: - Private

    /// What a request said about the account's sign-in, so a 401 can be told
    /// apart from a wrong password on a sign-in form.
    private struct AuthContext {
        let requiresAuth: Bool
        let sentToken: String?

        init(_ endpoint: some APIEndpoint, sentToken: String?) {
            self.requiresAuth = endpoint.requiresAuth
            self.sentToken = endpoint.requiresAuth ? sentToken : nil
        }
    }

    /// `validateStatus`, plus reporting a rejected sign-in before the error
    /// reaches the caller — so the sign-in sheet is already decided by the time
    /// the screen that made the request handles the failure.
    private func validate(_ response: URLResponse, data: Data, auth: AuthContext) async throws {
        do {
            try validateStatus(response, data: data)
        } catch {
            guard auth.requiresAuth,
                  (response as? HTTPURLResponse)?.statusCode == 401
            else { throw error }
            await Self.reportSignInRejected(sentToken: auth.sentToken)
            // An authenticated request's 401 always means the sign-in was turned
            // down, whatever the body says.
            throw PackRatError.unauthorized
        }
    }

    private static func reportSignInRejected(sentToken: String?) async {
        // Read here, inside the caller's task, where the task-local lives.
        let action = UserAction.id
        await MainActor.run {
            ReauthCoordinator.shared.signInRejected(sentToken: sentToken, action: action)
        }
    }

    private func execute<T: Decodable>(
        _ request: URLRequest,
        as _: T.Type,
        auth: AuthContext
    ) async throws -> T {
        #if DEBUG
        let method = request.httpMethod ?? "?"
        let url = request.url?.absoluteString ?? "?"
        if let body = request.httpBody, let bodyStr = String(data: body, encoding: .utf8) {
            print("→ \(method) \(url)\n  body: \(bodyStr)")
        } else {
            print("→ \(method) \(url)")
        }
        #endif

        let (data, response) = try await dataWithTransientRetry(for: request)

        #if DEBUG
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let raw = String(data: data, encoding: .utf8) ?? "<binary>"
        print("← \(status) \(url)\n  body: \(raw)")
        #endif

        // Better Auth sets `set-auth-token` on the response for sign-in /
        // sign-up. Capture it before validating status so even error paths
        // can't lose a freshly-rotated token (Better Auth rotates server-side).
        captureSessionTokenIfPresent(response)

        try await validate(response, data: data, auth: auth)
        return try decode(data, as: T.self)
    }

    private func dataWithTransientRetry(
        for request: URLRequest,
        attempts: Int = 2
    ) async throws -> (Data, URLResponse) {
        let startedAt = Date()
        var lastError: Error?

        for attempt in 0..<attempts {
            do {
                let (data, response) = try await session.data(for: request)
                if let http = response as? HTTPURLResponse,
                   (500...599).contains(http.statusCode),
                   attempt < attempts - 1 {
                    captureSessionTokenIfPresent(response)
                    try? await Task.sleep(for: .milliseconds(300))
                    continue
                }
                return (data, response)
            } catch {
                lastError = error
                if attempt < attempts - 1 {
                    try? await Task.sleep(for: .milliseconds(300))
                    continue
                }
            }
        }

        if let lastError {
            Self.reportTransportFailure(lastError, request: request, elapsed: Date().timeIntervalSince(startedAt))
        }
        throw lastError ?? PackRatError.unknown
    }

    /// Transport failures (timeouts, DNS, TLS, unreachable host) never get an
    /// HTTP status, so Sentry's failed-request capture misses them and a user
    /// stuck on a spinner leaves no trace. Report them here, after the retry,
    /// so each failed call is one event. Being offline and cancellation are
    /// expected in an offline-first app and are not reported.
    private static let unreportedURLErrorCodes: Set<URLError.Code> = [
        .cancelled,
        .notConnectedToInternet,
        .dataNotAllowed,
        .internationalRoamingOff,
    ]

    private static func reportTransportFailure(_ error: Error, request: URLRequest, elapsed: TimeInterval) {
        // Without a DSN the SDK is never started, and the first capture would
        // build its hub here, off the main thread, where it reads UIKit state.
        // The Main Thread Checker aborts on that in UI tests.
        guard SentrySDK.isEnabled,
              let urlError = error as? URLError,
              !unreportedURLErrorCodes.contains(urlError.code)
        else { return }
        let path = request.url?.path ?? "?"
        SentrySDK.capture(error: urlError) { scope in
            scope.setTag(value: "network", key: "feature")
            scope.setTag(value: path, key: "api_path")
            scope.setTag(value: String(urlError.code.rawValue), key: "url_error_code")
            scope.setExtras([
                "method": request.httpMethod ?? "?",
                "host": request.url?.host ?? "?",
                "elapsedSeconds": (elapsed * 10).rounded() / 10,
                "attempts": 2,
            ])
        }
    }

    /// Better Auth returns the session token in the `set-auth-token` response
    /// header on sign-in, sign-up, and any time the server rotates the token.
    /// Persist it so subsequent requests can use `Authorization: Bearer <token>`.
    private func captureSessionTokenIfPresent(_ response: URLResponse) {
        guard let http = response as? HTTPURLResponse else { return }
        // HTTPURLResponse header lookup is case-insensitive on Apple platforms.
        guard let token = http.value(forHTTPHeaderField: "set-auth-token"),
              !token.isEmpty
        else { return }
        KeychainService.shared.saveSessionToken(token)
    }

    private func buildRequest(_ endpoint: some APIEndpoint, sessionToken: String?) throws -> URLRequest {
        var components = URLComponents(
            url: baseURL.appendingPathComponent(endpoint.path),
            resolvingAgainstBaseURL: false
        )!

        if let items = endpoint.queryItems, !items.isEmpty {
            components.queryItems = items
            // `URLComponents` leaves a literal "+" alone, and the server's form
            // decoding reads it as a space, so a search for "a+b" became "a b".
            components.percentEncodedQuery = components.percentEncodedQuery?
                .replacingOccurrences(of: "+", with: "%2B")
        }

        guard let url = components.url else { throw PackRatError.unknown }

        var request = URLRequest(url: url)
        request.httpMethod = endpoint.method.rawValue
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        // Better Auth runs a CSRF Origin check on every POST. Native apps don't
        // send a browser Origin, so we identify ourselves with the deep-link
        // scheme — `packrat://` is the iOS/macOS bundle URL type and is
        // registered in the API's trustedOrigins list. The Expo client uses
        // the Better Auth `expo()` plugin which promotes its expo-origin
        // header to Origin; we go direct.
        request.setValue("packrat://", forHTTPHeaderField: "Origin")

        if endpoint.requiresAuth, let token = sessionToken {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        request.httpBody = endpoint.bodyData
        return request
    }

    private func validateStatus(_ response: URLResponse, data: Data) throws {
        guard let http = response as? HTTPURLResponse else { throw PackRatError.unknown }
        if (200...299).contains(http.statusCode) { return }

        let body = try? JSONDecoder().decode(APIErrorBody.self, from: data)
        if let code = body?.code.flatMap(AuthErrorCode.init(rawValue:)) {
            throw PackRatError.auth(code)
        }
        let message = body?.displayMessage

        switch http.statusCode {
        // A 401 on a sign-in attempt means "wrong credentials", not "your
        // session expired" — keep the server's wording when it gave us one.
        case 401 where message == nil: throw PackRatError.unauthorized
        case 404 where message == nil: throw PackRatError.notFound
        default:
            throw PackRatError.httpError(statusCode: http.statusCode, message: message)
        }
    }

    private func decode<T: Decodable>(_ data: Data, as _: T.Type) throws -> T {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            #if DEBUG
            let raw = String(data: data, encoding: .utf8) ?? "<binary>"
            print("✗ decode \(T.self) failed: \(error)\n  raw: \(raw)")
            #endif
            throw PackRatError.decodingError(error)
        }
    }
}

/// Error bodies come in two shapes:
///   - Better Auth (`/api/auth/**`): `{"message": "...", "code": "..."}`
///   - Elysia routes:                `{"error": "..."}`
/// Decoding only `error` silently dropped every Better Auth message, so auth
/// failures surfaced as a generic "could not be loaded" banner.
struct APIErrorBody: Decodable {
    let error: String?
    let message: String?
    let code: String?

    /// Nil unless `value` has non-whitespace content. A blank string is as absent as
    /// a missing key: `InlineErrorView` trims before rendering, so `{"message":"  "}`
    /// would otherwise suppress the 401/404 fallback and show the generic banner.
    private static func nonBlank(_ value: String?) -> String? {
        guard let value else { return nil }
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    /// Prefer the human-readable text; fall back to the machine code so an
    /// unrecognised body still says something specific. Blank strings are
    /// treated as absent so `{"message":""}` falls through rather than
    /// surfacing an empty banner.
    var displayMessage: String? {
        Self.nonBlank(message) ?? Self.nonBlank(error) ?? Self.nonBlank(code)
    }

    static func decodeMessage(from data: Data) -> String? {
        (try? JSONDecoder().decode(Self.self, from: data))?.displayMessage
    }
}
