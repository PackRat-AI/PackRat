import SwiftUI

/// The last step of an email sign-up: the six-digit code emailed to the
/// address. A correct code signs the account in; the auth gate takes it from
/// there. See docs/features/email-verification.md.
struct VerifyEmailView: View {
    @Environment(AuthManager.self) private var authManager
    let email: String
    /// Back to the form that sent the code, with its fields still filled in.
    let onWrongEmail: () -> Void

    static let codeLength = 6
    static let resendCooldown = 30

    @State private var code = ""
    @State private var isVerifying = false
    @State private var isResending = false
    @State private var error: String?
    @State private var notice: String?
    @State private var shakes = 0
    @State private var resendAvailableAt = Date().addingTimeInterval(TimeInterval(resendCooldown))
    @FocusState private var isCodeFocused: Bool

    var body: some View {
        authContainer {
            VStack(spacing: 24) {
                AuthHeader(
                    title: "Check your email",
                    subtitle: "Enter the 6-digit code we sent to \(email).",
                    symbol: "envelope.badge.fill"
                )

                codeField
                    .modifier(ShakeEffect(shakes: CGFloat(shakes)))
                    .animation(.default, value: shakes)

                if isVerifying {
                    ProgressView().controlSize(.small)
                }

                if let error {
                    InlineErrorView(message: error)
                        .accessibilityIdentifier("verify_email_error")
                } else if let notice {
                    Text(notice)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .accessibilityIdentifier("verify_email_notice")
                }

                resendButton

                Divider()

                Button("Wrong email?", action: onWrongEmail)
                    .buttonStyle(.plain)
                    .foregroundStyle(.tint)
                    .font(.callout)
                    .accessibilityIdentifier("verify_email_wrong_email")
            }
        }
        .keyboardDoneButton(isFocused: $isCodeFocused)
        .onAppear { isCodeFocused = true }
    }

    // MARK: - Code boxes

    /// One hidden text field drives six boxes, so paste, autofill from the
    /// email and deletion all behave like a single field.
    private var codeField: some View {
        ZStack {
            TextField("", text: $code)
                .textContentType(.oneTimeCode)
                #if os(iOS)
                .keyboardType(.numberPad)
                #endif
                .focused($isCodeFocused)
                .foregroundStyle(.clear)
                .tint(.clear)
                .accessibilityLabel("Verification code")
                .accessibilityIdentifier("verify_email_code")
                .onChange(of: code) { _, newValue in
                    let digits = String(newValue.filter(\.isNumber).prefix(Self.codeLength))
                    if digits != newValue { code = digits; return }
                    if !digits.isEmpty { error = nil }
                    if digits.count == Self.codeLength { verify(digits) }
                }
                .disabled(isVerifying)

            HStack(spacing: 10) {
                ForEach(0..<Self.codeLength, id: \.self) { index in
                    digitBox(at: index)
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        .onTapGesture { isCodeFocused = true }
    }

    private func digitBox(at index: Int) -> some View {
        let digits = Array(code)
        let digit = index < digits.count ? String(digits[index]) : ""
        let isCurrent = isCodeFocused && index == min(digits.count, Self.codeLength - 1)
        return Text(digit)
            .font(.title.monospacedDigit().weight(.semibold))
            .frame(maxWidth: 52)
            .frame(height: 60)
            .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(
                        error != nil ? Color.red : (isCurrent ? Color.accentColor : .clear),
                        lineWidth: 2
                    )
            }
    }

    // MARK: - Resend

    private var resendButton: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remaining = max(0, Int(resendAvailableAt.timeIntervalSince(context.date).rounded(.up)))
            Button {
                resend()
            } label: {
                if isResending {
                    ProgressView().controlSize(.small)
                } else if remaining > 0 {
                    Text("Resend code in \(remaining)s")
                        .monospacedDigit()
                } else {
                    Text("Resend code")
                }
            }
            .buttonStyle(.plain)
            .font(.callout)
            .foregroundStyle(remaining > 0 ? AnyShapeStyle(.secondary) : AnyShapeStyle(.tint))
            .disabled(remaining > 0 || isResending || isVerifying)
            .accessibilityIdentifier("verify_email_resend")
        }
    }

    // MARK: - Actions

    private func verify(_ digits: String) {
        guard !isVerifying else { return }
        isVerifying = true
        error = nil
        notice = nil
        Task {
            defer { isVerifying = false }
            do {
                try await authManager.verifyEmail(email: email, code: digits)
            } catch {
                code = ""
                shakes += 1
                self.error = error.localizedDescription
                isCodeFocused = true
            }
        }
    }

    private func resend() {
        guard !isResending else { return }
        isResending = true
        error = nil
        notice = nil
        Task {
            defer { isResending = false }
            do {
                try await authManager.resendVerificationCode(email: email)
                code = ""
                resendAvailableAt = Date().addingTimeInterval(TimeInterval(Self.resendCooldown))
                notice = "We sent a new code. Earlier codes no longer work."
                isCodeFocused = true
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

/// Horizontal shake for a rejected code.
private struct ShakeEffect: GeometryEffect {
    var shakes: CGFloat
    var animatableData: CGFloat {
        get { shakes }
        set { shakes = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: 8 * sin(shakes * .pi * 4), y: 0))
    }
}
