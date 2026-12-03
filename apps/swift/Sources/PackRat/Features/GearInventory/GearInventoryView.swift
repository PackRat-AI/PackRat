import SwiftUI
import SwiftData

// MARK: - Models

struct GearItem: Identifiable {
    let id: String
    let name: String
    let category: String?
    let weightInGrams: Double
    let quantity: Int
    let packName: String
    let packId: String
    let packItem: PackItem
}

// MARK: - View

struct GearInventoryView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var searchText = ""
    @State private var sortOrder: SortOrder = .name
    @State private var selection: GearItem.ID?
    @State private var detailItem: GearItem?
    @State private var editingItem: GearItem?
    @State private var pendingDeletion: GearItem?
    @State private var errorMessage: String?

    enum SortOrder: String, CaseIterable {
        case name = "Name"
        case weight = "Weight"
        case category = "Category"
    }

    private var allItems: [GearItem] {
        appState.packsVM.packs.flatMap { pack in
            pack.activeItems.map { item in
                GearItem(
                    id: "\(pack.id)-\(item.id)",
                    name: item.name,
                    category: item.category,
                    weightInGrams: item.weightInGrams,
                    quantity: item.quantity,
                    packName: pack.name,
                    packId: pack.id,
                    packItem: item
                )
            }
        }
    }

    private var filteredItems: [GearItem] {
        let items = searchText.isEmpty ? allItems : allItems.filter {
            $0.name.localizedCaseInsensitiveContains(searchText) ||
            ($0.category?.localizedCaseInsensitiveContains(searchText) == true)
        }
        switch sortOrder {
        case .name:     return items.sorted { $0.name < $1.name }
        case .weight:   return items.sorted { $0.weightInGrams > $1.weightInGrams }
        case .category: return items.sorted { ($0.category ?? "") < ($1.category ?? "") }
        }
    }

    private var totalWeight: Double {
        allItems.reduce(0) { $0 + $1.weightInGrams * Double($1.quantity) }
    }

    var body: some View {
        Group {
            if appState.packsVM.isLoading && appState.packsVM.packs.isEmpty {
                ProgressView("Loading inventory…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if allItems.isEmpty {
                EmptyStateView(
                    "No Gear Yet",
                    subtitle: "Add items to your packs to see them here",
                    systemImage: "shippingbox"
                )
            } else {
                inventoryList
            }
        }
        .navigationTitle("Gear Inventory")
        .searchable(text: $searchText, prompt: "Search gear")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    ForEach(SortOrder.allCases, id: \.self) { order in
                        Button {
                            sortOrder = order
                        } label: {
                            Label(
                                order.rawValue,
                                systemImage: order == sortOrder ? "checkmark" : "circle"
                            )
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(sortOrder.rawValue)
                        Image(systemName: "arrow.up.arrow.down")
                    }
                    .font(.subheadline)
                    .fixedSize()
                }
                .accessibilityIdentifier("gear_inventory_sort")
                .accessibilityLabel("Sort gear inventory")
                .accessibilityValue(sortOrder.rawValue)
            }
        }
        .sheet(item: $detailItem) { item in
            PackItemDetailView(item: item.packItem, packId: item.packId, viewModel: appState.packsVM)
        }
        .sheet(item: $editingItem) { item in
            PackItemFormView(packId: item.packId, viewModel: appState.packsVM, existingItem: item.packItem)
        }
        .alert(
            "Delete \(pendingDeletion?.name ?? "Item")?",
            isPresented: Binding(
                get: { pendingDeletion != nil },
                set: { if !$0 { pendingDeletion = nil } }
            ),
            presenting: pendingDeletion
        ) { item in
            Button("Delete", role: .destructive) { delete(item) }
            Button("Cancel", role: .cancel) {}
        } message: { item in
            Text("\"\(item.name)\" will be removed from \(item.packName). This cannot be undone.")
        }
        .alert(
            "Couldn't Delete Item",
            isPresented: Binding(
                get: { errorMessage != nil },
                set: { if !$0 { errorMessage = nil } }
            )
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(errorMessage ?? "")
        }
        .task { await appState.packsVM.load(context: modelContext) }
        .userRefreshable { await appState.packsVM.load(context: modelContext) }
    }

    private var inventoryList: some View {
        List(selection: $selection) {
            Section {
                HStack(spacing: 10) {
                    statChip(value: "\(allItems.count)", label: "Items", symbol: "archivebox.fill")
                    statChip(value: formattedWeight(totalWeight), label: "Total", symbol: "scalemass.fill")
                    statChip(value: "\(appState.packsVM.packs.count)", label: "Packs", symbol: "backpack.fill")
                }
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
                .selectionDisabled()
            }

            ForEach(filteredItems) { item in
                GearItemRow(item: item)
                    .contentShape(Rectangle())
                    .tag(item.id)
                    .swipeActions(edge: .trailing) {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            pendingDeletion = item
                        }
                    }
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        #endif
        .contextMenu(forSelectionType: GearItem.ID.self) { ids in
            if let item = gearItem(ids.first) {
                Button("Open", systemImage: "info.circle") { detailItem = item }
                Button("Edit", systemImage: "pencil") { editingItem = item }
                Divider()
                Button("Delete", systemImage: "trash", role: .destructive) {
                    pendingDeletion = item
                }
            }
        } primaryAction: { ids in
            if let item = gearItem(ids.first) { detailItem = item }
        }
        #if os(macOS)
        .onDeleteCommand {
            if let item = gearItem(selection) { pendingDeletion = item }
        }
        #endif
    }

    private func gearItem(_ id: GearItem.ID?) -> GearItem? {
        guard let id else { return nil }
        return allItems.first { $0.id == id }
    }

    private func delete(_ item: GearItem) {
        pendingDeletion = nil
        UserAction.start {
            do {
                try await appState.packsVM.deleteItem(item.packItem.id, from: item.packId, context: modelContext)
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }

    private func statChip(value: String, label: String, symbol: String) -> some View {
        VStack(spacing: 2) {
            HStack(spacing: 4) {
                Image(systemName: symbol)
                    .font(.caption2)
                    .foregroundStyle(Color.accentColor)
                Text(value)
                    .font(.subheadline.bold())
                    .lineLimit(1)
                    .minimumScaleFactor(0.78)
            }
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(.fill.tertiary, in: RoundedRectangle(cornerRadius: 10))
    }

    private func formattedWeight(_ grams: Double) -> String {
        weightUnit.display(grams: grams)
    }
}

// MARK: - Row

private struct GearItemRow: View {
    let item: GearItem

    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.name)
                    .font(.body)
                    .lineLimit(2)
                    .layoutPriority(1)
                Spacer()
                if item.weightInGrams > 0 {
                    Text(formattedWeight(item.weightInGrams * Double(item.quantity)))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) {
                    metadataItems
                }
                VStack(alignment: .leading, spacing: 2) {
                    metadataItems
                }
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private var metadataItems: some View {
        if let cat = item.category {
            Label(cat.capitalized, systemImage: "tag")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        Label(item.packName, systemImage: "backpack")
            .font(.caption2)
            .foregroundStyle(.secondary)
            .lineLimit(1)
        if item.quantity > 1 {
            Text("×\(item.quantity)")
                .font(.caption2.bold())
                .foregroundStyle(Color.accentColor)
                .lineLimit(1)
        }
    }

    private func formattedWeight(_ grams: Double) -> String {
        weightUnit.display(grams: grams)
    }
}
