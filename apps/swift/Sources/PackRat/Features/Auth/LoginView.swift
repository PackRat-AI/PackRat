import SwiftUI

struct LoginView: View {
    @Environment(AuthManager.self) private var authManager
    let onRegisterTapped: () -> Void
    let onForgotPasswordTapped: () -> Void
    /// Back to the welcome screen, which is the only route to guest mode.
    let onBackTapped: () -> Void

    @State private var email = ""
    @State private var password = ""
    @State private var isLoading = false
    @State private var error: String?
    /// Set when the account has not verified its email yet; the server has
    /// just emailed it a fresh code.
    @State private var verifyingEmail: String?

    var body: some View {
        if let verifyingEmail {
            VerifyEmailView(email: verifyingEmail, onWrongEmail: { self.verifyingEmail = nil })
        } else {
            form
        }
    }

    private var form: some View {
        authContainer {
            VStack(spacing: 22) {
                AuthHeader(title: "Sign In", subtitle: "Access your packs, trips, and saved gear.", symbol: "backpack.fill")

                VStack(spacing: 0) {
                    TextField("Email", text: $email)
                        .textContentType(.emailAddress)
                        #if os(iOS)
                        .keyboardType(.emailAddress)
                        .autocapitalization(.none)
                        #endif
                        .autocorrectionDisabled()
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .accessibilityIdentifier("login_email")

                    Divider().padding(.leading, 14)

                    SecureField("Password", text: $password)
                        .textContentType(.password)
                        #if os(iOS)
                        .submitLabel(.go)
                        #endif
                        .onSubmit { submit() }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .accessibilityIdentifier("login_password")
                }
                .authGroupedSurface()

                if let error {
                    LoginInlineErrorView(message: error)
                }

                VStack(spacing: 12) {
                    Button(action: submit) {
                        Group {
                            if isLoading {
                                ProgressView().controlSize(.small)
                            } else {
                                Text("Sign In")
                                    .frame(maxWidth: .infinity)
                            }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(isLoading || email.isEmpty || password.isEmpty)
                    .accessibilityIdentifier("login_submit")

                    Button("Forgot Password?", action: onForgotPasswordTapped)
                        .buttonStyle(.plain)
                        .font(.callout)
                        .foregroundStyle(.tint)
                        .accessibilityIdentifier("forgot_password_link")
                }

                Button("Don't have an account? Sign Up", action: onRegisterTapped)
                    .buttonStyle(.plain)
                    .foregroundStyle(.tint)
                    .font(.callout)

                AuthProviderButtons(
                    isLoading: $isLoading,
                    error: $error,
                    identifierPrefix: "auth"
                )

                Button(action: onBackTapped) {
                    Label("Back", systemImage: "chevron.left")
                        .font(.callout)
                }
                .buttonStyle(.plain)
                .foregroundStyle(.secondary)
                .accessibilityIdentifier("login_back")
            }
        }
    }

    private func submit() {
        guard !isLoading, !email.isEmpty, !password.isEmpty else { return }
        isLoading = true
        error = nil
        Task {
            defer { isLoading = false }
            do {
                try await authManager.login(email: email, password: password)
            } catch PackRatError.auth(.emailNotVerified) {
                verifyingEmail = email.trimmingCharacters(in: .whitespaces)
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

private struct LoginInlineErrorView: View {
    let message: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "exclamationmark.circle.fill")
                .foregroundStyle(.red)
            Text(message)
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(3)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.red.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .accessibilityIdentifier("login_error")
    }
}

@ViewBuilder
func authContainer<Content: View>(@ViewBuilder content: () -> Content) -> some View {
    #if os(macOS)
    // Centred in a tall window, scrollable in a short one.
    let card = content()
    GeometryReader { proxy in
        ScrollView {
            card
                .padding(40)
                .frame(width: 420)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 32)
                .frame(maxWidth: .infinity, minHeight: proxy.size.height)
        }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(.background)
    #else
    ScrollView {
        content()
            .padding(.horizontal, 24)
            .padding(.vertical, 36)
            .frame(maxWidth: 430)
            .frame(maxWidth: .infinity)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .scrollDismissesKeyboard(.interactively)
    #endif
}

struct AuthHeader: View {
    enum Artwork {
        /// The PackRat rat mark, for the auth flow's first screen.
        case logo
        case symbol(String)
    }

    let title: String
    let subtitle: String
    let artwork: Artwork

    init(title: String, subtitle: String, symbol: String) {
        self.init(title: title, subtitle: subtitle, artwork: .symbol(symbol))
    }

    init(title: String, subtitle: String, artwork: Artwork) {
        self.title = title
        self.subtitle = subtitle
        self.artwork = artwork
    }

    var body: some View {
        VStack(spacing: 12) {
            artworkView
                .foregroundStyle(.tint)
                // Decorative: the title below says the same thing, and without
                // this VoiceOver reads the raw SF Symbol name
                // ("person.crop.circle.badge.plus" → "Add People/Follow").
                .accessibilityHidden(true)

            VStack(spacing: 5) {
                Text(title)
                    .font(.largeTitle.bold())
                    .multilineTextAlignment(.center)
                Text(subtitle)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
    }

    @ViewBuilder
    private var artworkView: some View {
        switch artwork {
        case .logo:
            Image("LogoMark")
                .renderingMode(.template)
                .resizable()
                .scaledToFit()
                .frame(width: 84, height: 84)
        case .symbol(let name):
            Image(systemName: name)
                .font(.system(size: 42, weight: .semibold))
                .symbolRenderingMode(.hierarchical)
        }
    }
}

struct AuthRowButton: View {
    let title: String
    let symbol: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.tint)
                    .frame(width: 24)
                Text(title)
                    .foregroundStyle(.primary)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

extension View {
    func authGroupedSurface() -> some View {
        self
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(.separator.opacity(0.35), lineWidth: 0.5)
            }
    }
}
