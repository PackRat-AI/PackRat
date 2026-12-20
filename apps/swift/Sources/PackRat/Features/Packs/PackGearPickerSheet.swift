import SwiftData
import SwiftUI

/// Add from Gear Inventory, inside a pack: the user's gear grouped by
/// category, with search and category chips. Gear already in the pack shows
/// as added; the rest can be ticked, and the button counts the selection.
/// Retired gear is not offered. See docs/features/gear-inventory.md.
struct PackGearPickerSheet: View {
    /// Where the picked gear goes. A pack links each entry to its inventory
    /// item and shows gear it already carries as added; a template just lists it.
    enum Destination {
        case pack(String)
        case template(addGear: ([GearItem]) async -> (added: Int, failed: Int))
    }

    let destination: Destination
    let onAdded: (_ added: Int, _ failed: Int) -> Void

    init(destination: Destination, onAdded: @escaping (_ added: Int, _ failed: Int) -> Void) {
        self.destination = destination
        self.onAdded = onAdded
    }

    init(packId: String, onAdded: @escaping (_ added: Int, _ failed: Int) -> Void) {
        self.init(destination: .pack(packId), onAdded: onAdded)
    }

    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var query = GearInventoryQuery()
    @State private var selected = Set<String>()
    @State private var isAdding = false

    private var packItems: [PackItem] {
        guard case .pack(let packId) = destination else { return [] }
        return appState.packsVM.pack(withId: packId)?.activeItems ?? []
    }

    private var sections: [GearSection] {
        var q = query
        q.showsRetired = false
        q.sort = .name
        return q.sections(appState.gearVM.items)
    }

    private var addTitle: String {
        switch selected.count {
        case 0: "Add"
        case 1: "Add 1 Item"
        default: "Add \(selected.count) Items"
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if !appState.gearVM.hasLoaded {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if appState.gearVM.activeItems.isEmpty {
                    UnavailableStateView(
                        title: "No Gear Yet",
                        subtitle: "Gear you add to your inventory shows up here, ready to put in any pack.",
                        systemImage: "shippingbox"
                    )
                } else {
                    list
                }
            }
            .navigationTitle("From Gear Inventory")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(addTitle) { add() }
                        .disabled(selected.isEmpty || isAdding)
                        .keyboardShortcut(.defaultAction)
                        .accessibilityIdentifier("pack_gear_picker_add")
                }
            }
            .task { await appState.gearVM.load(context: modelContext) }
        }
        .presentationDetents([.large])
        .formSheetSize(minWidth: 520, minHeight: 600)
    }

    private var list: some View {
        List {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        FilterChip(title: "All", isOn: query.categories.isEmpty) { query.categories.removeAll() }
                        ForEach(GearInventoryLogic.categories(in: appState.gearVM.items), id: \.self) { category in
                            FilterChip(title: category, isOn: query.categories.contains(category)) {
                                if query.categories.contains(category) {
                                    query.categories.remove(category)
                                } else {
                                    query.categories.insert(category)
                                }
                            }
                        }
                    }
                    .padding(.vertical, 2)
                }
                .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 0))
            }
            ForEach(sections) { section in
                Section(section.category) {
                    ForEach(section.items) { item in
                        row(item)
                    }
                }
            }
            if sections.isEmpty {
                Text("No gear matches.").foregroundStyle(.secondary)
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .searchable(text: $query.searchText, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search your gear")
        #else
        .sheetSearchField(text: $query.searchText, prompt: "Search your gear", focusOnAppear: false)
        #endif
    }

    private func row(_ item: GearItem) -> some View {
        let added = GearInventoryLogic.isInPack(item, items: packItems)
        let isOn = selected.contains(item.id)
        return Button {
            if isOn { selected.remove(item.id) } else { selected.insert(item.id) }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: added || isOn ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(added ? Color.secondary : (isOn ? Color.accentColor : Color.secondary))
                GearThumbnail(item: item, size: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.name).foregroundStyle(added ? .secondary : .primary).lineLimit(2)
                    let detail = [item.brand?.trimmedNonEmpty, item.weight > 0 ? item.displayWeight(in: weightUnit) : nil]
                        .compactMap { $0 }
                    if !detail.isEmpty {
                        Text(detail.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if added {
                    Text("Added").font(.caption.weight(.medium)).foregroundStyle(.secondary)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(added)
        .accessibilityAddTraits(isOn ? .isSelected : [])
        .accessibilityIdentifier("pack_gear_picker_row_\(item.id)")
    }

    private func add() {
        let gear = appState.gearVM.items.filter { selected.contains($0.id) }
        isAdding = true
        UserAction.start {
            switch destination {
            case .pack(let packId):
                let result = await GearPacking.add(
                    gear, to: packId, packs: appState.packsVM, inventory: appState.gearVM, context: modelContext
                )
                onAdded(result.added.count, result.failed)
            case .template(let addGear):
                let result = await addGear(gear)
                onAdded(result.added, result.failed)
            }
            dismiss()
        }
    }
}
