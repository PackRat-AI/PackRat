import SwiftUI

/// Opens a shared pack link (`packratai.com/packs/<id>`) to someone else's pack
/// over whatever is on screen, the way a shared post opens. The user's own
/// packs never reach here: `AppState.apply` selects those in the Packs list.
struct PackLinkPresenter: ViewModifier {
    let appState: AppState
    @Environment(AuthManager.self) private var authManager

    @State private var presented: PresentedPack?
    @State private var failure: FeedAlert?
    @State private var isOpening = false
    @State private var isJoining = false

    private struct PresentedPack: Identifiable {
        let id = UUID()
        let pack: Pack
    }

    func body(content: Content) -> some View {
        content
            .task(id: appState.pendingPackLink) { await resolve() }
            .task(id: appState.pendingJoinToken) { await join() }
            .overlay {
                if isOpening {
                    ProgressView(isJoining ? "Joining the Pack…" : "Opening Pack…")
                        .padding(.horizontal, 24)
                        .padding(.vertical, 18)
                        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
                        .transition(.opacity)
                        .accessibilityIdentifier("pack_link_opening")
                }
            }
            .animation(.easeInOut(duration: 0.2), value: isOpening)
            .sheet(item: $presented) { presented in
                LinkedPackSheet(pack: presented.pack, viewModel: appState.packsVM)
                    #if os(iOS)
                    // Sheets don't inherit it on iPhone, and the detail needs it
                    // to switch to My Packs and open a copy made from here.
                    .environment(appState)
                    #endif
            }
            .alert(
                failure?.title ?? "",
                isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } }),
                presenting: failure
            ) { _ in
                Button("OK", role: .cancel) { failure = nil }
            } message: { failure in
                Text(failure.message)
            }
    }

    private func resolve() async {
        guard let packId = appState.pendingPackLink else { return }
        defer { appState.pendingPackLink = nil }

        guard authManager.isAuthenticated else {
            failure = FeedAlert(
                title: "Sign In to See This Pack",
                message: "Sign in or create an account to see packs other hikers share."
            )
            return
        }

        isOpening = true
        defer { isOpening = false }
        do {
            let pack = try await PackService.shared.getPack(packId)
            presented = PresentedPack(pack: pack)
        } catch {
            if Self.isNotFound(error) {
                failure = FeedAlert(
                    title: "Pack Unavailable",
                    message: "This pack is private now or was deleted."
                )
            } else {
                failure = .failure("Couldn't Open Pack", error)
            }
        }
    }

    /// Joins a shared pack from an invite link, then opens it. The user's own
    /// pack, or one they are already in, simply opens.
    private func join() async {
        guard let token = appState.pendingJoinToken else { return }
        // A newer invite may replace this one while it is in flight; only
        // clear state this join still owns.
        defer { if appState.pendingJoinToken == token { appState.pendingJoinToken = nil } }

        guard authManager.isAuthenticated else {
            failure = FeedAlert(
                title: "Sign In to Join This Pack",
                message: "Sign in or create an account, then open the invite link again."
            )
            return
        }

        isOpening = true
        isJoining = true
        defer {
            if appState.pendingJoinToken == token {
                isOpening = false
                isJoining = false
            }
        }
        do {
            let joined = try await SharedPacksStore.shared.join(token: token)
            if joined.role == .owner, appState.packsVM.packs.contains(where: { $0.id == joined.packId }) {
                appState.apply(.pack(id: joined.packId))
                return
            }
            let pack = try await appState.packsVM.loadSharedPack(joined.packId)
            presented = PresentedPack(pack: pack)
        } catch let error as SharedPackRequestError where error.code == .joinLinkNotFound {
            failure = FeedAlert(
                title: "This Invite Link No Longer Works",
                message: "Ask the person who shared it to send you a new link."
            )
        } catch {
            failure = FeedAlert(title: "Couldn't Join This Pack", message: error.localizedDescription)
        }
    }

    private static func isNotFound(_ error: Error) -> Bool {
        guard let packRatError = error as? PackRatError else { return false }
        switch packRatError {
        case .notFound: return true
        case .httpError(let status, _): return status == 404
        default: return false
        }
    }
}

private struct LinkedPackSheet: View {
    let pack: Pack
    let viewModel: PacksViewModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PackDetailView(pack: pack, viewModel: viewModel)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") { dismiss() }
                    }
                }
        }
        #if os(macOS)
        .frame(minWidth: 520, minHeight: 600)
        #endif
    }
}
