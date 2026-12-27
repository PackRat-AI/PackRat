import SwiftUI
import SwiftData

// Opened via openWindow(id: "pack", value: packId)
struct PackWindowView: View {
    let packId: String
    @Environment(\.modelContext) private var modelContext
    @State private var viewModel = PacksViewModel()
    /// False until the first lookup finishes, so the window shows a loader
    /// rather than "Pack not found" before it has looked.
    @State private var hasLookedUp = false
    @Environment(AuthManager.self) private var authManager

    private var pack: Pack? {
        viewModel.pack(withId: packId)
    }

    var body: some View {
        Group {
            if let pack {
                // Its own stack so the detail's links can push.
                NavigationStack {
                    PackDetailView(pack: pack, viewModel: viewModel)
                }
            } else if !hasLookedUp {
                ProgressView("Loading…")
                    .frame(minWidth: 600, minHeight: 400)
            } else {
                ContentUnavailableView("Pack not found", systemImage: "backpack")
                    .frame(minWidth: 600, minHeight: 400)
            }
        }
        // A standalone pack window can be open alongside the main window
        // showing the same pack, or a Trip window linking it (#2667).
        .adoptsPackRevisions(into: viewModel)
        .task {
            defer { hasLookedUp = true }
            // Opened from Explore with the list already fetched: nothing to load.
            if viewModel.publicPacks.contains(where: { $0.id == packId }) { return }
            await viewModel.load(context: modelContext)
            // Explore is paged, so the pack may sit past any page fetched
            // here; ask for it by id instead.
            if viewModel.pack(withId: packId) == nil {
                await viewModel.lookUpPack(packId)
            }
        }
    }
}
