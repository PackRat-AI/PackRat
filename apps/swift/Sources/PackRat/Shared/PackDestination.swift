import SwiftUI

extension View {
    /// Pushes a pack onto the current stack while `packId` is set, so backing
    /// out returns to the screen that showed it.
    func packDestination(_ packId: Binding<String?>, packs: PacksViewModel) -> some View {
        navigationDestination(item: packId) { id in
            if let pack = packs.pack(withId: id) {
                PackDetailView(pack: pack, viewModel: packs)
            } else {
                UnavailableStateView(title: "Pack Not Found", systemImage: "backpack")
            }
        }
    }
}
