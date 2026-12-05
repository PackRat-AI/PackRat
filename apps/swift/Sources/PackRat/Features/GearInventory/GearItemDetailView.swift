import SwiftData
import SwiftUI

/// One owned item: its photo and facts, the packs that carry it, its catalog
/// page, and the actions to edit, add to a pack, duplicate, retire or delete.
/// Pushed on iPhone and iPad; the inspector beside the table on the Mac.
struct GearItemDetailView: View {
    let gearId: String
    let viewModel: GearInventoryViewModel
    let packsViewModel: PacksViewModel
    var isInspector = false
    let onAddToPack: (GearItem) -> Void
    let onDelete: (GearItem) -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @Environment(\.dismiss) private var dismiss
    @State private var showingEdit = false
    @State private var duplicateDraft: GearItem?
    @State private var catalogItem: CatalogItem?
    @State private var isLoadingCatalog = false

    private var item: GearItem? { viewModel.item(withId: gearId) }

    var body: some View {
        if let item {
            content(item)
        } else {
            UnavailableStateView(title: "Gear Not Found", systemImage: "shippingbox")
        }
    }

    private func content(_ item: GearItem) -> some View {
        List {
            Section {
                header(item)
                    .listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
                    .listRowSeparator(.hidden)
            }

            Section("Details") {
                LabeledContent("Category", value: item.displayCategory)
                if let brand = item.brand?.trimmedNonEmpty {
                    LabeledContent("Brand", value: brand)
                }
                LabeledContent("Weight", value: item.weight > 0 ? item.displayWeight(in: weightUnit) : "Not set")
                LabeledContent("Quantity", value: "\(item.quantity)")
                if item.quantity > 1, item.weight > 0 {
                    LabeledContent("Total Weight", value: weightUnit.display(grams: item.totalWeightInGrams))
                }
                LabeledContent("Status", value: item.status.label)
            }

            if item.purchasePrice != nil || item.purchaseDateValue != nil {
                Section("Purchase") {
                    if let price = item.purchasePrice {
                        LabeledContent("Price Paid", value: ShoppingListItem.priceText(price))
                    }
                    if let date = item.purchaseDateValue {
                        LabeledContent("Purchased", value: date.formatted(date: .abbreviated, time: .omitted))
                    }
                }
            }

            if let notes = item.notes?.trimmedNonEmpty {
                Section("Notes") {
                    Text(notes).textSelection(.enabled)
                }
            }

            packsSection(item)

            if item.catalogItemId != nil {
                Section {
                    catalogLink(item)
                        .listRowSeparator(.hidden)
                }
            }

            actions(item)
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        #endif
        .navigationTitle(isInspector ? "" : item.name)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
            if !isInspector {
                ToolbarItem(placement: .primaryAction) {
                    Button("Edit") { showingEdit = true }
                        .accessibilityIdentifier("gear_detail_edit")
                }
            }
        }
        .sheet(isPresented: $showingEdit) {
            GearItemFormView(mode: .edit(item), viewModel: viewModel)
        }
        .sheet(item: $duplicateDraft) { draft in
            GearItemFormView(mode: .add(draft), viewModel: viewModel)
        }
        .task(id: item.catalogItemId) {
            catalogItem = nil
            await loadCatalogItem(item)
        }
    }

    /// Item actions. On the Mac they stack as plain buttons with no row
    /// separators between them; iPhone keeps the grouped action rows.
    @ViewBuilder
    private func actions(_ item: GearItem) -> some View {
        #if os(macOS)
        Section {
            VStack(alignment: .leading, spacing: 8) {
                actionButtons(item)
            }
            .padding(.vertical, 4)
            .listRowSeparator(.hidden)
        }
        #else
        Section { actionButtons(item) }
        #endif
    }

    @ViewBuilder
    private func actionButtons(_ item: GearItem) -> some View {
        Button("Add to Pack", systemImage: "backpack") { onAddToPack(item) }
            .disabled(item.isRetired)
        Button("Duplicate", systemImage: "plus.square.on.square") { duplicate(item) }
        Button(item.isRetired ? "Restore" : "Retire",
               systemImage: item.isRetired ? "arrow.uturn.backward" : "archivebox") {
            toggleRetired(item)
        }
        Button("Delete", systemImage: "trash", role: .destructive) {
            onDelete(item)
            if !isInspector { dismiss() }
        }
    }

    private func header(_ item: GearItem) -> some View {
        HStack(alignment: .top, spacing: 14) {
            GearThumbnail(item: item, size: isInspector ? 64 : 84)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.name)
                    .font(isInspector ? .headline : .title3.weight(.semibold))
                    .fixedSize(horizontal: false, vertical: true)
                if let brand = item.brand?.trimmedNonEmpty {
                    Text(brand).font(.subheadline).foregroundStyle(.tint)
                }
                HStack(spacing: 6) {
                    if item.weight > 0 {
                        Label(item.displayWeight(in: weightUnit), systemImage: "scalemass")
                    }
                    if item.isRetired {
                        Text("Retired")
                            .font(.caption2.weight(.semibold))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(.secondary.opacity(0.15), in: Capsule())
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                if isInspector {
                    Button("Edit") { showingEdit = true }
                        .controlSize(.small)
                        .padding(.top, 4)
                }
            }
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private func packsSection(_ item: GearItem) -> some View {
        let packIds = GearInventoryLogic.packIds(for: item, packs: packsViewModel.packs)
        let packs = packIds.compactMap { packsViewModel.pack(withId: $0) }
        Section {
            if packs.isEmpty {
                Text("Not in any pack yet.").foregroundStyle(.secondary)
            } else {
                ForEach(packs) { pack in
                    packRow(pack)
                }
            }
        } header: {
            Text("In Packs")
        }
    }

    @ViewBuilder
    private func packRow(_ pack: Pack) -> some View {
        let label = Label {
            VStack(alignment: .leading, spacing: 1) {
                Text(pack.name)
                Text("\(pack.itemCount) items · \(weightUnit.display(grams: pack.totalWeight))")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        } icon: {
            Image(systemName: pack.category?.symbol ?? "backpack")
        }
        if isInspector {
            Button {
                appState.selectedPackId = pack.id
                appState.navItem = .packs
            } label: {
                label.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            NavigationLink {
                PackDetailView(pack: pack, viewModel: packsViewModel)
            } label: {
                label
            }
        }
    }

    @ViewBuilder
    private func catalogLink(_ item: GearItem) -> some View {
        if let catalogItem {
            NavigationLink {
                CatalogItemDetailView(item: catalogItem, packsViewModel: packsViewModel, isPushed: true)
            } label: {
                Label("View in Gear Catalog", systemImage: "magnifyingglass")
            }
        } else {
            HStack {
                Label("View in Gear Catalog", systemImage: "magnifyingglass")
                Spacer()
                if isLoadingCatalog { ProgressView().controlSize(.small) }
            }
            .foregroundStyle(.secondary)
        }
    }

    private func loadCatalogItem(_ item: GearItem) async {
        guard let id = item.catalogItemId else { return }
        isLoadingCatalog = true
        defer { isLoadingCatalog = false }
        if let details = try? await CatalogService.shared.details(id: id) {
            catalogItem = details.item
        }
    }

    private func duplicate(_ item: GearItem) {
        duplicateDraft = GearItem(
            name: item.name, category: item.category, brand: item.brand, weight: item.weight,
            weightUnit: item.weightUnit, quantity: item.quantity, image: item.image,
            notes: item.notes, catalogItemId: item.catalogItemId
        )
    }

    private func toggleRetired(_ item: GearItem) {
        var updated = item
        updated.status = item.isRetired ? .active : .retired
        UserAction.start { await viewModel.update(updated, context: modelContext) }
    }
}

/// The photo for a gear row, or a category glyph when there is none.
struct GearThumbnail: View {
    let item: GearItem
    var size: CGFloat = 44

    var body: some View {
        RemoteImage(url: item.image, contentMode: .fill, cornerRadius: size * 0.2) {
            RoundedRectangle(cornerRadius: size * 0.2, style: .continuous)
                .fill(.tint.opacity(0.12))
                .overlay {
                    Image(systemName: GearThumbnail.symbol(for: item.displayCategory))
                        .font(.system(size: size * 0.4, weight: .semibold))
                        .foregroundStyle(.tint)
                }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.2, style: .continuous))
        .accessibilityHidden(true)
    }

    static func symbol(for category: String) -> String {
        let c = category.lowercased()
        if c.contains("tent") || c.contains("shelter") { return "tent" }
        if c.contains("pack") { return "backpack" }
        if c.contains("sleep") || c.contains("quilt") || c.contains("bag") { return "moon.zzz" }
        if c.contains("water") || c.contains("filter") || c.contains("hydration") { return "drop" }
        if c.contains("cook") || c.contains("kitchen") || c.contains("food") || c.contains("stove") { return "fork.knife" }
        if c.contains("cloth") || c.contains("jacket") || c.contains("layer") || c.contains("rain") { return "tshirt" }
        if c.contains("light") || c.contains("lamp") { return "flashlight.on.fill" }
        if c.contains("aid") || c.contains("safety") || c.contains("first") { return "cross.case" }
        if c.contains("navigation") || c.contains("electronic") { return "location.north.circle" }
        if c.contains("foot") || c.contains("shoe") || c.contains("boot") { return "shoe" }
        return "shippingbox"
    }
}
