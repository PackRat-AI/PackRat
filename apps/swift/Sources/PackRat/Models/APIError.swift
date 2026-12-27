import Foundation

enum PackRatError: Error, LocalizedError {
    case networkError(Error)
    case httpError(statusCode: Int, message: String?)
    case decodingError(Error)
    case unauthorized
    case notFound
    /// A Better Auth rejection the app acts on, identified by its machine code.
    case auth(AuthErrorCode)
    case unknown

    var errorDescription: String? {
        switch self {
        case .networkError(let e):           return e.localizedDescription
        case .httpError(_, let msg):         return msg ?? "An error occurred"
        case .decodingError:                 return "Failed to parse server response"
        case .unauthorized:                  return "Sign in to continue."
        case .notFound:                      return "The requested resource was not found"
        case .auth(let code):                return code.message
        case .unknown:                       return "An unknown error occurred"
        }
    }
}

/// Better Auth error codes for email verification. Only these are lifted out of
/// `httpError`; every other auth failure keeps the server's message.
enum AuthErrorCode: String {
    case emailNotVerified = "EMAIL_NOT_VERIFIED"
    case invalidCode = "INVALID_OTP"
    case codeExpired = "OTP_EXPIRED"
    case tooManyAttempts = "TOO_MANY_ATTEMPTS"

    var message: String {
        switch self {
        case .emailNotVerified: return "Enter the code we sent to your email to finish signing in."
        case .invalidCode: return "That code didn't match. Check the email and try again."
        case .codeExpired: return "That code has expired. Send a new one to continue."
        case .tooManyAttempts: return "That code has had too many tries. Send a new one to continue."
        }
    }
}
