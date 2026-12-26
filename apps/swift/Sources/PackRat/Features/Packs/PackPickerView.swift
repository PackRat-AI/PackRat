import SwiftData
import SwiftUI

/// Picks one of the user's packs: most recently edited first, with search, a
/// checkmark on packs that already hold what is being added, and **New Pack**
/// at the top so a user with no packs is never stuck.
///
/// Shared by Add to Pack from the catalog and from Gear Inventory. Meant to be
/// the root of a `NavigationStack` the caller owns.
struct PackPickerView: View {
    let packsViewModel: PacksViewModel
    /// Whether a pack already holds what is being added.
    var alreadyHolds: (Pack) -> Bool = { _ in false }
    var footnote: String?
    let onPick: (Pack) -> Void

    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var searchText = ""
    @State private var showingNewPack = false
    @State private var newPackName = ""

    private var packs: [Pack] {
        let mine = packsViewModel.packs.activePacks.sorted {
            ($0.updatedAt?.toDate() ?? .distantPast) > ($1.updatedAt?.toDate() ?? .distantPast)
        }
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return mine }
        return mine.filter { $0.name.localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        List {
            Section {
                Button {
                    newPackName = ""
                    showingNewPack = true
                } label: {
                    Label("New Pack", systemImage: "plus.circle.fill")
                        .font(.body.weight(.medium))
                }
                .accessibilityIdentifier("pack_picker_new_pack")
            }

            Section {
                if packs.isEmpty {
                    Text(searchText.isEmpty
                         ? "You don’t have any packs yet. Start one with New Pack."
                         : "No packs match “\(searchText)”.")
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(packs) { pack in
                        Button { onPick(pack) } label: { row(pack) }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("pack_picker_row_\(pack.id)")
                    }
                }
            } footer: {
                if let footnote { Text(footnote) }
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .searchable(text: $searchText, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search packs")
        #else
        .sheetSearchField(text: $searchText, prompt: "Search packs", focusOnAppear: false)
        #endif
        .alert("New Pack", isPresented: $showingNewPack) {
            TextField("Pack name", text: $newPackName)
            Button("Create") { createPack() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Name the pack this gear is going into.")
        }
    }

    private func row(_ pack: Pack) -> some View {
        HStack(spacing: 12) {
            Image(systemName: pack.category?.symbol ?? "backpack")
                .font(.title3)
                .foregroundStyle(.tint)
                .frame(width: 36, height: 36)
                .background(.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(pack.name).font(.body.weight(.medium)).lineLimit(1)
                Text(summary(pack)).font(.caption).foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            if alreadyHolds(pack) {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(.green)
                    .accessibilityLabel("Already in this pack")
            }
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.tertiary)
        }
        .contentShape(Rectangle())
        .padding(.vertical, 2)
    }

    private func summary(_ pack: Pack) -> String {
        let count = pack.itemCount
        let items = count == 1 ? "1 item" : "\(count) items"
        return "\(items) · \(weightUnit.display(grams: pack.totalWeight))"
    }

    private func createPack() {
        let name = newPackName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        UserAction.start {
            let pack = await packsViewModel.createPack(
                name: name, description: nil, category: nil, isPublic: false, context: modelContext
            )
            onPick(pack)
        }
    }
}
