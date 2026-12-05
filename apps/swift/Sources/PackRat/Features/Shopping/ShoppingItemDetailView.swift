import SwiftData
import SwiftUI

/// One Shopping List entry: what it is, what it costs, where to buy it, the
/// pack it is for, and the actions to edit, mark purchased or delete.
struct ShoppingItemDetailView: View {
    let itemId: String
    var isInspector = false
    let onTogglePurchased: (ShoppingListItem) -> Void
    let onDelete: (ShoppingListItem) -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.weightUnit) private var weightUnit
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var showingEdit = false
    @State private var details: CatalogItemDetails?

    private var item: ShoppingListItem? { appState.shoppingVM.item(withId: itemId) }

    var body: some View {
        if let item {
            content(item)
        } else {
            UnavailableStateView(title: "Item Not Found", systemImage: "cart")
        }
    }

    private func content(_ item: ShoppingListItem) -> some View {
        List {
            Section {
                HStack(alignment: .top, spacing: 14) {
                    RemoteImage(url: item.image, contentMode: .fill, cornerRadius: 12) {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(.tint.opacity(0.12))
                            .overlay { Image(systemName: "cart").font(.title2).foregroundStyle(.tint) }
                    }
                    .frame(width: isInspector ? 64 : 84, height: isInspector ? 64 : 84)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.name).font(isInspector ? .headline : .title3.weight(.semibold))
                        if let brand = item.brand?.trimmedNonEmpty {
                            Text(brand).font(.subheadline).foregroundStyle(.tint)
                        }
                        if item.isPurchased, let date = item.purchasedDate {
                            Label("Bought \(date.formatted(date: .abbreviated, time: .omitted))", systemImage: "checkmark.circle.fill")
                                .font(.caption)
                                .foregroundStyle(.green)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.vertical, 4)
                .listRowSeparator(.hidden)
            }

            Section("Details") {
                LabeledContent("Category", value: item.displayCategory)
                LabeledContent("Quantity", value: "\(item.quantity)")
                if !item.displayWeight(in: weightUnit).isEmpty {
                    LabeledContent("Weight", value: item.displayWeight(in: weightUnit))
                }
                if let price = item.estimatedPrice {
                    LabeledContent("Estimated Price", value: ShoppingListItem.priceText(price))
                    if item.quantity > 1, let total = item.lineTotal {
                        LabeledContent("Total", value: ShoppingListItem.priceText(total))
                    }
                }
            }

            whereToBuy(item)

            if let packId = item.packId, let pack = appState.packsVM.pack(withId: packId) {
                Section("For Pack") {
                    packLink(pack)
                }
            }

            if let notes = item.notes?.trimmedNonEmpty {
                Section("Notes") { Text(notes).textSelection(.enabled) }
            }

            if let details {
                Section {
                    NavigationLink {
                        CatalogItemDetailView(item: details.item, packsViewModel: appState.packsVM, isPushed: true)
                    } label: {
                        Label("View in Gear Catalog", systemImage: "magnifyingglass")
                    }
                    .listRowSeparator(.hidden)
                }
            }

            actions(item)
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .navigationTitle(isInspector ? "" : item.name)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Edit") { showingEdit = true }
                    .accessibilityIdentifier("shopping_detail_edit")
            }
        }
        .sheet(isPresented: $showingEdit) {
            ShoppingItemFormView(mode: .edit(item), viewModel: appState.shoppingVM, packsViewModel: appState.packsVM)
        }
        .task(id: item.catalogItemId) {
            details = nil
            guard let id = item.catalogItemId else { return }
            details = try? await CatalogService.shared.details(id: id)
        }
    }

    /// Item actions. On the Mac they stack as plain buttons with no row
    /// separators between them; iPhone keeps the grouped action rows.
    @ViewBuilder
    private func actions(_ item: ShoppingListItem) -> some View {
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
    private func actionButtons(_ item: ShoppingListItem) -> some View {
        Button(item.isPurchased ? "Mark as Not Purchased" : "Mark Purchased",
               systemImage: item.isPurchased ? "arrow.uturn.backward.circle" : "checkmark.circle") {
            onTogglePurchased(item)
        }
        .accessibilityIdentifier("shopping_detail_toggle_purchased")
        Button("Delete", systemImage: "trash", role: .destructive) {
            onDelete(item)
            if !isInspector { dismiss() }
        }
    }

    /// The retailer the catalog lists with its price and stock, then any other
    /// links it has for the product.
    @ViewBuilder
    private func whereToBuy(_ item: ShoppingListItem) -> some View {
        if let details {
            let product = details.item
            let productURL = URL(string: product.productUrl)
            let others = details.links.filter { URL(string: $0.url) != nil && $0.url != product.productUrl }
            if productURL != nil || !others.isEmpty {
                Section("Where to Buy") {
                    if let productURL {
                        Button { openURL(productURL) } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(product.seller?.trimmedNonEmpty ?? productURL.host() ?? "Retailer")
                                        .foregroundStyle(.primary)
                                    Text(product.isInStock ? "In stock" : "Out of stock")
                                        .font(.caption)
                                        .foregroundStyle(product.isInStock ? Color.secondary : Color.red)
                                }
                                Spacer()
                                if let price = details.displayPrice {
                                    Text(price).font(.body.weight(.semibold)).foregroundStyle(.green)
                                }
                                Image(systemName: "arrow.up.right.square").foregroundStyle(.tint)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    ForEach(others, id: \.url) { link in
                        if let url = URL(string: link.url) {
                            Link(destination: url) {
                                Label(link.title.trimmedNonEmpty ?? url.host() ?? "Link", systemImage: "arrow.up.right.square")
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func packLink(_ pack: Pack) -> some View {
        let label = Label(pack.name, systemImage: pack.category?.symbol ?? "backpack")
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
                PackDetailView(pack: pack, viewModel: appState.packsVM)
            } label: { label }
        }
    }
}
