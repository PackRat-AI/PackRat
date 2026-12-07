import Sentry
import SwiftData
import SwiftUI

/// Duplicate: copies someone else's public pack into My Packs.
///
/// Gated on both controls every feature ships with: the `enableDuplicatePacks`
/// runtime flag decides whether the action is offered at all, and the
/// `duplicate-packs` feature-access key decides who may use it. A viewer who
/// sees the action but lacks access gets the early-access paywall on tap,
/// the same upsell `EarlyAccessGate` shows for gated screens.
enum PackDuplication {
    static let flagKey = "enableDuplicatePacks"
    static let accessKey = "duplicate-packs"

    /// Whether Duplicate appears anywhere. Access is checked on tap.
    @MainActor static var isOffered: Bool { FeatureFlagStore.shared.isEnabled(flagKey) }

    /// What a failed duplicate means for the person who tapped it.
    enum FailureKind: Equatable {
        /// The viewer lacks access; open the paywall rather than an alert.
        case needsAccess
        /// The sign-in was rejected; the app's sign-in prompt takes it from here.
        case signInRequired
        /// The pack is no longer public or was deleted. Retrying cannot help.
        case unavailable
        /// The copy's id is already taken. Retry with a fresh id.
        case idConflict
        /// Offline, a timeout or a struggling server. Retrying may help.
        case retryable
        /// Anything else.
        case failed
    }

    static func classify(_ error: Error) -> FailureKind {
        switch SignInExpiry.classify(error) {
        case .rejected: return .signInRequired
        case .transient: return .retryable
        case .unrelated: break
        }
        switch error {
        case PackRatError.httpError(403, _): return .needsAccess
        case PackRatError.notFound, PackRatError.httpError(404, _): return .unavailable
        case PackRatError.httpError(409, _): return .idConflict
        default: return .failed
        }
    }
}

/// The alert shown when a duplicate cannot finish.
struct PackDuplicationFailure: Identifiable, Equatable {
    let id = UUID()
    let title: String
    let message: String
    let isRetryable: Bool

    static let offline = PackDuplicationFailure(
        title: "Couldn\u{2019}t Duplicate Pack",
        message: "Check your connection and try again.",
        isRetryable: true
    )
    static let cannotVerifyAccess = PackDuplicationFailure(
        title: "Can\u{2019}t Verify Your Access",
        message: "Reconnect to the internet and try again.",
        isRetryable: true
    )
    static let unavailable = PackDuplicationFailure(
        title: "Pack Unavailable",
        message: "This pack is no longer public.",
        isRetryable: false
    )
    static let failed = PackDuplicationFailure(
        title: "Couldn\u{2019}t Duplicate Pack",
        message: "Something went wrong. Please try again later.",
        isRetryable: false
    )
}

extension View {
    /// Runs a Duplicate request for the screen: checks access, makes the copy,
    /// and either hands the copy to `onDuplicated` or explains what went wrong
    /// while leaving the viewer where they are.
    ///
    /// Set `request` to the pack to copy; it is cleared as soon as it is taken.
    /// Attach at a screen root, like `.paywall`, which this hosts.
    func duplicatesPacks(
        request: Binding<Pack?>,
        viewModel: PacksViewModel,
        onDuplicated: @escaping (Pack) -> Void
    ) -> some View {
        modifier(
            PackDuplicationPresenter(
                request: request, viewModel: viewModel, onDuplicated: onDuplicated
            )
        )
    }
}

private struct PackDuplicationPresenter: ViewModifier {
    @Binding var request: Pack?
    let viewModel: PacksViewModel
    let onDuplicated: (Pack) -> Void

    @Environment(\.modelContext) private var modelContext
    @State private var source: Pack?
    /// The copy's id, kept across retries of one tap so a request that landed
    /// but lost its response replays the same copy instead of making another.
    @State private var pendingCopyId: String?
    @State private var isRunning = false
    @State private var failure: PackDuplicationFailure?
    @State private var isPaywallPresented = false

    func body(content: Content) -> some View {
        content
            .onChange(of: request?.id) { _, _ in
                guard let pack = request else { return }
                request = nil
                guard !isRunning else { return }
                source = pack
                pendingCopyId = UUID().uuidString.lowercased()
                UserAction.start { await run() }
            }
            .overlay {
                if isRunning {
                    ZStack {
                        Color.black.opacity(0.12).ignoresSafeArea()
                        ProgressView()
                            .controlSize(.large)
                            .padding(22)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
                    }
                    .accessibilityIdentifier("pack_duplicate_progress")
                }
            }
            // Bare `Button`s only — see PacksListView: a modifier on an alert
            // action wraps it and the alert degrades into a clipped popover.
            .alert(
                failure?.title ?? "",
                isPresented: Binding(
                    get: { failure != nil },
                    set: { if !$0 { failure = nil } }
                ),
                presenting: failure
            ) { shown in
                if shown.isRetryable {
                    Button("Try Again") { UserAction.start { await run() } }
                    Button("Cancel", role: .cancel) { reset() }
                } else {
                    Button("OK", role: .cancel) { reset() }
                }
            } message: { shown in
                Text(shown.message)
            }
            .paywall(
                isPresented: $isPaywallPresented,
                featureKey: PackDuplication.accessKey,
                onEntitlementChanged: { Task { await FeatureAccessStore.shared.refresh() } }
            )
    }

    private func reset() {
        source = nil
        pendingCopyId = nil
    }

    private func run() async {
        guard let source, let copyId = pendingCopyId else { return }
        isRunning = true
        defer { isRunning = false }

        // Fail closed, like `EarlyAccessGate`: decide only once access is known.
        let access = FeatureAccessStore.shared
        if !access.isResolved { await access.refresh() }
        guard access.isResolved else {
            failure = .cannotVerifyAccess
            return
        }
        guard access.isAllowed(PackDuplication.accessKey) else {
            reset()
            isPaywallPresented = true
            return
        }

        SentrySDK.addBreadcrumb(Self.breadcrumb(sourceId: source.id))
        do {
            let copy = try await viewModel.duplicatePack(
                source.id, newId: copyId, context: modelContext
            )
            reset()
            onDuplicated(copy)
        } catch {
            handle(error, sourceId: source.id)
        }
    }

    private func handle(_ error: Error, sourceId: String) {
        switch PackDuplication.classify(error) {
        case .needsAccess:
            // The server's answer is newer than the cached one; resync it.
            reset()
            Task { await FeatureAccessStore.shared.refresh() }
            isPaywallPresented = true
        case .signInRequired:
            reset()
        case .unavailable:
            viewModel.removePublicPack(sourceId)
            failure = .unavailable
        case .idConflict:
            pendingCopyId = UUID().uuidString.lowercased()
            failure = .offline
        case .retryable:
            failure = .offline
        case .failed:
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: "packs", key: "feature")
                scope.setTag(value: "duplicatePack", key: "action")
                scope.setExtra(value: sourceId, key: "sourcePackId")
                if case PackRatError.httpError(let status, let message) = error {
                    scope.setExtra(value: status, key: "httpStatus")
                    scope.setExtra(value: message ?? "", key: "errorMessage")
                }
            }
            failure = .failed
        }
    }

    private static func breadcrumb(sourceId: String) -> Breadcrumb {
        let crumb = Breadcrumb(level: .info, category: "packs")
        crumb.message = "Duplicate pack started"
        crumb.data = ["sourcePackId": sourceId]
        return crumb
    }
}
