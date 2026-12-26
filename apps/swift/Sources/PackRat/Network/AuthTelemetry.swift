import Foundation
import Sentry

/// Sentry helpers for the sign-in lifecycle: expiry, silent restore,
/// re-authentication and account switching.
enum AuthTelemetry {
    static func breadcrumb(_ message: String, data: [String: Any] = [:]) {
        let crumb = Breadcrumb(level: .info, category: "auth")
        crumb.message = message
        crumb.data = data
        SentrySDK.addBreadcrumb(crumb)
    }

    /// Captures the original error, tagged for the auth feature.
    static func capture(_ error: Error, action: String, extra: [String: Any] = [:]) {
        SentrySDK.capture(error: error) { scope in
            scope.setTag(value: "auth", key: "feature")
            scope.setTag(value: action, key: "action")
            var extras = extra
            if case let PackRatError.httpError(statusCode, _) = error {
                extras["httpStatus"] = statusCode
            }
            if !extras.isEmpty { scope.setExtras(extras) }
        }
    }
}
