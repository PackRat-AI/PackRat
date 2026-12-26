import AuthenticationServices
import SwiftData
import SwiftUI

/// Signs an expired account back in without leaving what the person was doing.
///
/// Locked to the same account: it offers the method the account used on this
/// device first, with the email filled in and fixed. Signing in as anyone else
/// is a separate, deliberate step ("Use a Different Account") that says what
/// happens to this account's unsynced changes before it goes ahead.
struct ReauthSheet: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.modelContext) private var modelContext

    @State private var password = ""
    @State private var isLoading = false
    @State private var error: String?
    @State private var mismatch: SignInResult?
    @State private var confirmingSwitch = false

    private var user: User? { authManager.currentUser }

    /// Methods to offer. The account's own method alone when this platform can
    /// do it; otherwise every method that works here, with the email fixed.
    private var methods: [SignInMethod] {
        let available: [SignInMethod] = {
            var all: [SignInMethod] = [.apple, .email]
            #if os(iOS)
            all.insert(.google, at: 1)
            #endif
            return AppFeatureFlags.enableOAuth ? all : [.email]
        }()
        if let method = authManager.signInMethod, available.contains(method) {
            return [method]
        }
        return available
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    header
                    VStack(spacing: 12) {
                        ForEach(methods, id: \.self) { method in
                            methodView(method)
                        }
                    }
                    if let error {
                        InlineErrorView(message: error)
                    }
                    Button("Use a Different Account") {
                        confirmingSwitch = true
                    }
                    .buttonStyle(.borderless)
                    .font(.callout)
                    .disabled(isLoading)
                    .accessibilityIdentifier("reauth_switch_account")
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 28)
                .frame(maxWidth: 430)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Not Now") { dismiss() }
                        .accessibilityIdentifier("reauth_not_now")
                }
            }
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
        }
        #if os(macOS)
        .frame(width: 440, height: 520)
        #endif
        .interactiveDismissDisabled(isLoading)
        .onDisappear { declineMismatch() }
        .onChange(of: authManager.isSignInExpired) { _, expired in
            if !expired { dismiss() }
        }
        .alert("Use a different account?", isPresented: $confirmingSwitch) {
            Button("Use Different Account") {
                dismiss()
                authManager.switchAccount()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(switchWarning)
        }
        .alert(
            "Switch to \(mismatch?.user.email ?? "this account")?",
            isPresented: Binding(get: { mismatch != nil }, set: { if !$0 { declineMismatch() } })
        ) {
            Button("Switch Account") { confirmMismatchSwitch() }
            Button("Cancel", role: .cancel) { declineMismatch() }
        } message: {
            Text(mismatchWarning)
        }
        .accessibilityIdentifier("reauth_sheet")
    }

    // MARK: - Header

    private var header: some View {
        VStack(spacing: 14) {
            AvatarView(url: user?.avatarUrl, fallbackText: user?.initials ?? "", size: 64)
                .accessibilityHidden(true)
            VStack(spacing: 6) {
                Text("Continue as \(firstNameOrEmail)")
                    .font(.title2.bold())
                    .multilineTextAlignment(.center)
                if let email = user?.email, email != firstNameOrEmail {
                    Text(email)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            Text("Sign in again to sync your changes. Everything on this device stays as it is.")
                .font(.callout)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var firstNameOrEmail: String {
        guard let user else { return "" }
        if let first = user.firstName?.trimmingCharacters(in: .whitespaces), !first.isEmpty { return first }
        return user.displayName
    }

    // MARK: - Methods

    @ViewBuilder
    private func methodView(_ method: SignInMethod) -> some View {
        switch method {
        case .apple:
            SignInWithAppleButton(.continue) { request in
                // No scopes: the account already has its name and email, and
                // Apple only returns them on the first authorization anyway.
                request.requestedScopes = []
            } onCompletion: { result in
                signInWithApple(result)
            }
            .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
            .frame(height: 44)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .disabled(isLoading)
            .accessibilityIdentifier("reauth_apple")
        case .google:
            #if os(iOS)
            Button {
                run { try await authManager.loginWithGoogle(expecting: user?.id) }
            } label: {
                Label("Continue with Google", systemImage: "g.circle")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
            .disabled(isLoading)
            .accessibilityIdentifier("reauth_google")
            #else
            EmptyView()
            #endif
        case .email:
            emailForm
        }
    }

    private var emailForm: some View {
        VStack(spacing: 12) {
            VStack(spacing: 0) {
                HStack {
                    Text(user?.email ?? "")
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer()
                    Image(systemName: "lock.fill")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("reauth_email")

                Divider().padding(.leading, 14)

                SecureField("Password", text: $password)
                    .textContentType(.password)
                    #if os(iOS)
                    .submitLabel(.go)
                    #endif
                    .onSubmit(signInWithEmail)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .accessibilityIdentifier("reauth_password")
            }
            .authGroupedSurface()

            Button(action: signInWithEmail) {
                Group {
                    if isLoading {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("Sign In")
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(isLoading || password.isEmpty)
            .accessibilityIdentifier("reauth_submit")
        }
    }

    // MARK: - Actions

    private func signInWithEmail() {
        guard let email = user?.email, !password.isEmpty else { return }
        run { try await authManager.login(email: email, password: password, expecting: user?.id) }
    }

    private func signInWithApple(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else {
                error = "Apple didn't return a usable sign-in. Try again."
                return
            }
            run { try await authManager.loginWithApple(credential: credential, expecting: user?.id) }
        case .failure(let failure):
            // Backing out of Apple's sheet is a choice, not an error.
            if (failure as? ASAuthorizationError)?.code != .canceled {
                error = failure.localizedDescription
            }
        }
    }

    private func run(_ operation: @escaping () async throws -> Void) {
        guard !isLoading else { return }
        isLoading = true
        error = nil
        Task {
            defer { isLoading = false }
            do {
                try await operation()
                password = ""
            } catch let different as SignInAccountMismatch {
                mismatch = different.result
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    /// Keeps the expired account and ends the other account's new sign-in on
    /// the server, so it is not left open with nobody holding it.
    private func declineMismatch() {
        guard let result = mismatch else { return }
        mismatch = nil
        Task { await authManager.endUnkeptSignIn(result) }
    }

    private func confirmMismatchSwitch() {
        guard let result = mismatch else { return }
        mismatch = nil
        do {
            try authManager.commitSignIn(result, expecting: nil)
            dismiss()
        } catch {
            AuthTelemetry.capture(error, action: "confirmAccountSwitch")
            self.error = error.localizedDescription
        }
    }

    // MARK: - Copy

    private var pendingCount: Int {
        AccountData.pendingWriteCount(owner: user?.id, in: modelContext)
    }

    private var switchWarning: String {
        let pending = pendingCount
        let account = user?.email ?? "this account"
        guard pending > 0 else {
            return "\(account) stays on this device and comes back when you sign in to it again."
        }
        let changes = pending == 1 ? "1 change that hasn't synced" : "\(pending) changes that haven't synced"
        return "\(account) has \(changes). They stay on this device and sync when you sign in to it again."
    }

    private var mismatchWarning: String {
        let other = mismatch?.user.email ?? "That account"
        let account = user?.email ?? "this account"
        return "You signed in as \(other), not \(account). Anything from \(account) that hasn't synced stays on this device and syncs when you sign in to it again."
    }
}

/// Presents the sign-in sheet and the guest-data choice over the signed-in app.
private struct ReauthPresenter: ViewModifier {
    @Environment(AuthManager.self) private var authManager

    func body(content: Content) -> some View {
        @Bindable var coordinator = ReauthCoordinator.shared
        content
            .sheet(isPresented: $coordinator.isPresenting) {
                ReauthSheet()
                    .environment(authManager)
            }
            .alert(
                "Add your packs and trips to this account?",
                isPresented: Binding(
                    get: { authManager.guestDataDecision != nil },
                    set: { if !$0 { authManager.guestDataDecision = nil } }
                ),
                presenting: authManager.guestDataDecision
            ) { _ in
                Button("Add to Account") { authManager.addGuestDataToAccount() }
                Button("Keep Separate", role: .cancel) { authManager.keepGuestDataSeparate() }
            } message: { decision in
                Text(
                    "You have packs and trips from guest mode on this device. Add them to \(decision.accountEmail), or keep them separate and find them again in guest mode."
                )
            }
    }
}

extension View {
    /// Attach once, at the root of the signed-in app.
    func presentsReauthentication() -> some View {
        modifier(ReauthPresenter())
    }
}

/// The one control every "sign in to sync" surface uses: re-authenticates an
/// expired account in place, or takes a guest to sign-in.
struct SignInToSyncButton: View {
    @Environment(AuthManager.self) private var authManager
    var title = "Sign In"

    var body: some View {
        if authManager.isSignInExpired {
            Button(title) { ReauthCoordinator.shared.present() }
                .accessibilityIdentifier("sign_in_to_sync_button")
        } else if authManager.isGuest {
            Button("Sign In or Create Account") { authManager.signOut() }
                .accessibilityIdentifier("guest_limited_sign_in")
        }
    }
}
