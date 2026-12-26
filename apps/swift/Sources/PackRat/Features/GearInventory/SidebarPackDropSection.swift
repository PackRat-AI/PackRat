#if os(macOS)
import SwiftData
import SwiftUI

/// The user's packs in the Mac sidebar while Gear Inventory is open, each a
/// drop target for gear dragged out of the inventory table.
struct SidebarPackDropSection: View {
    let appState: AppState
    @Environment(\.modelContext) private var modelContext
    @Environment(\.undoManager) private var undoManager
    @State private var targetedPackId: String?

    /// Newest-created first. Creation date never changes, so dropping gear
    /// on a pack (which bumps its modified date) does not reshuffle the list.
    private var packs: [Pack] {
        appState.packsVM.packs.activePacks.sorted {
            let lhs = $0.createdAt?.toDate() ?? .distantPast
            let rhs = $1.createdAt?.toDate() ?? .distantPast
            return lhs == rhs ? $0.id < $1.id : lhs > rhs
        }
    }

    var body: some View {
        if !packs.isEmpty {
            Section("Packs") {
                ForEach(packs.prefix(12)) { pack in
                    Label(pack.name, systemImage: pack.category?.symbol ?? "backpack")
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                        .listRowBackground(
                            targetedPackId == pack.id ? Color.accentColor.opacity(0.25) : Color.clear
                        )
                        .onTapGesture {
                            appState.selectedPackId = pack.id
                            appState.navItem = .packs
                        }
                        .dropDestination(for: String.self) { values, _ in
                            let ids = Set(values.flatMap(GearDragPayload.decode))
                            guard !ids.isEmpty else { return false }
                            drop(ids, on: pack)
                            return true
                        } isTargeted: { targeted in
                            targetedPackId = targeted ? pack.id : (targetedPackId == pack.id ? nil : targetedPackId)
                        }
                        .help("Drop gear here to add it to \(pack.name)")
                        .accessibilityIdentifier("sidebar_pack_\(pack.id)")
                }
            }
        }
    }

    private func drop(_ ids: Set<String>, on pack: Pack) {
        let gear = appState.gearVM.items.filter { ids.contains($0.id) && !$0.isRetired }
        guard !gear.isEmpty else { return }
        UserAction.start {
            let result = await GearPacking.add(
                gear, to: pack.id, packs: appState.packsVM, inventory: appState.gearVM, context: modelContext
            )
            let undo: @MainActor () -> Void = {
                UserAction.start {
                    await GearPacking.undo(
                        result, packId: pack.id, packs: appState.packsVM, inventory: appState.gearVM, context: modelContext
                    )
                    appState.gearBanner = GearPacking.undoneBanner(for: result, packName: pack.name)
                }
            }
            var actions: [ActionBanner.Action] = []
            if !result.added.isEmpty {
                actions.append(.init(title: "Undo", perform: undo))
                undoManager?.registerAction("Add to Pack", undo: undo)
            }
            actions.append(.init(title: "View Pack") {
                appState.selectedPackId = pack.id
                appState.navItem = .packs
            })
            appState.gearBanner = ActionBanner(
                message: GearPacking.message(for: result, packName: pack.name),
                systemImage: result.added.isEmpty ? "info.circle.fill" : "checkmark.circle.fill",
                actions: actions
            )
        }
    }
}
#endif
