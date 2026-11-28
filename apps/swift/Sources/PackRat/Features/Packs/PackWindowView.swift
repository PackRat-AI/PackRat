import SwiftUI
import SwiftData

// Opened via openWindow(id: "pack", value: packId)
struct PackWindowView: View {
    let packId: String
    @Environment(\.modelContext) private var modelContext
    @State private var viewModel = PacksViewModel()
    @State private var isLoadingPublic = false
    @Environment(AuthManager.self) private var authManager

    private var pack: Pack? {
        viewModel.pack(withId: packId)
    }

    var body: some View {
        Group {
            if viewModel.isLoading || isLoadingPublic {
                ProgressView("Loading…")
                    .frame(minWidth: 600, minHeight: 400)
            } else if let pack {
                // Its own stack so the detail's links can push.
                NavigationStack {
                    PackDetailView(pack: pack, viewModel: viewModel)
                }
            } else {
                ContentUnavailableView("Pack not found", systemImage: "backpack")
                    .frame(minWidth: 600, minHeight: 400)
            }
        }
        // A standalone pack window can be open alongside the main window
        // showing the same pack, or a Trip window linking it (#2667).
        .adoptsPackRevisions(into: viewModel)
        .task {
            await viewModel.load(context: modelContext)
            // Not one of the user's packs: it was opened from Explore.
            if viewModel.pack(withId: packId) == nil {
                isLoadingPublic = true
                await viewModel.loadPublicPacks()
                isLoadingPublic = false
            }
        }
    }
}
