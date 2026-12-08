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

    private struct PresentedPack: Identifiable {
        let id = UUID()
        let pack: Pack
    }

    func body(content: Content) -> some View {
        content
            .task(id: appState.pendingPackLink) { await resolve() }
            .overlay {
                if isOpening {
                    ProgressView("Opening Pack…")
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
