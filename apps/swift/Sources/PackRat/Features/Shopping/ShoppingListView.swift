import SwiftData
import SwiftUI

/// Gear to buy, synced to the account. See docs/features/shopping-list.md.
///
/// A Reminders-style list with a round checkbox on each row. Ticking an item
/// moves it to Purchased and into Gear Inventory, with Undo in a banner. On the
/// Mac the selected item shows in an inspector, Delete removes it and ⌘Z undoes.
struct ShoppingListView: View {
    @Environment(AppState.self) private var appState
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.undoManager) private var undoManager

    @State private var query = ShoppingListQuery()
    @AppStorage("shoppingList.sort") private var savedSort = ShoppingSort.category.rawValue
    @State private var showsPurchased = false
    @State private var showingAddFlow = false
    @State private var manualDraft: ShoppingListItem?
    @State private var editing: ShoppingListItem?
    @State private var selection = Set<String>()
    @State private var showingClearConfirmation = false
    #if os(macOS)
    @State private var showingInspector = true
    #endif

    private var vm: ShoppingListViewModel { appState.shoppingVM }

    var body: some View {
        @Bindable var state = appState
        Group {
            if !authManager.isAuthenticated {
                GuestLimitedView(
                    "Sign In to Keep a Shopping List",
                    subtitle: "Keep track of the gear you still need, with prices, and move it into your gear when you buy it. Your packs keep working without an account.",
                    systemImage: "cart"
                )
            } else if !vm.hasLoaded {
                ProgressView("Loading your list…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = vm.error, vm.items.isEmpty {
                ErrorView(error) { await vm.load(context: modelContext) }
            } else if vm.items.isEmpty {
                emptyState
            } else {
                list
            }
        }
        .navigationTitle("Shopping List")
        .onAppear { query.sort = ShoppingSort(rawValue: savedSort) ?? .category }
        .onChange(of: query.sort) { _, sort in savedSort = sort.rawValue }
        .task {
            guard authManager.isAuthenticated else { return }
            await vm.load(context: modelContext)
            if appState.packsVM.packs.isEmpty { await appState.packsVM.load(context: modelContext) }
            if !appState.gearVM.hasLoaded { await appState.gearVM.load(context: modelContext) }
        }
        .sheet(isPresented: $showingAddFlow) {
            AddShoppingItemFlow(
                viewModel: vm,
                packsViewModel: appState.packsVM,
                onSaved: { open($0) },
                onAlreadyListed: { existing in
                    appState.shoppingBanner = ActionBanner(
                        message: "\(existing.name) is already on your list.",
                        systemImage: "cart.fill"
                    )
                    open(existing)
                }
            )
        }
        .sheet(item: $manualDraft) { draft in
            ShoppingItemFormView(mode: .add(draft), viewModel: vm, packsViewModel: appState.packsVM)
        }
        .sheet(item: $editing) { item in
            ShoppingItemFormView(mode: .edit(item), viewModel: vm, packsViewModel: appState.packsVM)
        }
        .confirmationDialog("Clear purchased items?", isPresented: $showingClearConfirmation, titleVisibility: .visible) {
            Button("Clear Purchased", role: .destructive) { clearPurchased() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("They come off the list. The gear stays in your Gear Inventory.")
        }
        .actionBanner($state.shoppingBanner)
    }

    // MARK: Empty

    private var emptyState: some View {
        UnavailableStateView(
            title: "Nothing to Buy",
            subtitle: "Keep track of the gear you still need, with what it costs and where to get it.",
            systemImage: "cart",
            accessibilityIdentifier: "shopping_list_empty"
        ) {
            VStack(spacing: 10) {
                Button("Browse the catalog") { appState.navItem = .catalog }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("shopping_empty_browse_catalog")
                Button("Add an item") { showingAddFlow = true }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("shopping_empty_add_item")
            }
        }
    }

    // MARK: List

    private var totalText: String {
        let count = ShoppingListLogic.remainingCount(of: vm.items)
        let total = ShoppingListLogic.estimatedTotal(of: vm.items)
        let items = count == 1 ? "1 item to buy" : "\(count) items to buy"
        return total > 0 ? "\(items) (est. \(ShoppingListItem.priceText(total)))" : items
    }

    private var list: some View {
        let sections = query.toBuySections(vm.items)
        let purchased = query.purchased(vm.items)
        return List(selection: $selection) {
            Section {
                // Plain summary under the title, not a card row.
                Text(totalText)
                    .font(.title3.weight(.semibold))
                    .accessibilityIdentifier("shopping_list_total")
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .selectionDisabled()
            }
            #if os(macOS)
            .listSectionSeparator(.hidden)
            #endif

            if sections.isEmpty && ShoppingListLogic.remainingCount(of: vm.items) == 0 {
                Section {
                    Label("You’ve bought everything on your list.", systemImage: "checkmark.circle")
                        .foregroundStyle(.secondary)
                        .selectionDisabled()
                }
            }

            ForEach(sections) { section in
                Section {
                    ForEach(section.items) { item in
                        row(item)
                    }
                } header: {
                    if !section.title.isEmpty { Text(section.title) }
                }
                #if os(macOS)
                .listSectionSeparator(.hidden)
                #endif
            }

            if !purchased.isEmpty {
                Section {
                    if showsPurchased {
                        ForEach(purchased) { item in
                            row(item)
                        }
                    }
                } header: {
                    HStack {
                        Button {
                            withAnimation(.snappy) { showsPurchased.toggle() }
                        } label: {
                            HStack(spacing: 6) {
                                Text("Purchased (\(purchased.count))")
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .rotationEffect(.degrees(showsPurchased ? 90 : 0))
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("shopping_purchased_toggle")
                        Spacer()
                        Button("Clear") { showingClearConfirmation = true }
                            .font(.subheadline)
                            .textCase(nil)
                            .accessibilityIdentifier("shopping_clear_purchased")
                    }
                }
                #if os(macOS)
                .listSectionSeparator(.hidden)
                #endif
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        #else
        .onDeleteCommand { delete(selection) }
        .contextMenu(forSelectionType: String.self) { ids in
            menu(for: ids)
        } primaryAction: { ids in
            if ids.count == 1, let id = ids.first, let item = vm.item(withId: id) { editing = item }
        }
        #endif
        #if os(macOS)
        .searchable(text: $query.searchText, placement: .toolbar, prompt: "Search your list")
        #else
        .searchable(text: $query.searchText, prompt: "Search your list")
        #endif
        .refreshable { await vm.load(context: modelContext) }
        .toolbar {
            ToolbarItem {
                Button { showingAddFlow = true } label: {
                    Label("Add Item", systemImage: "plus")
                }
                .keyboardShortcut("n", modifiers: .command)
                .accessibilityIdentifier("shopping_list_add")
            }
            ToolbarItem {
                Menu {
                    Picker("Sort By", selection: $query.sort) {
                        ForEach(ShoppingSort.allCases) { Text($0.label).tag($0) }
                    }
                } label: {
                    Label("Sort", systemImage: "arrow.up.arrow.down")
                }
                .accessibilityIdentifier("shopping_list_sort")
            }
            #if os(macOS)
            if !showingInspector {
                ToolbarItem {
                    Button { showingInspector = true } label: {
                        Label("Inspector", systemImage: "sidebar.trailing")
                    }
                    .help("Show inspector")
                }
            }
            #endif
        }
        #if os(macOS)
        // Add, Sort and Search sit over the list they act on; the toggle is
        // declared inside the inspector so it sits in the section above it.
        .inspector(isPresented: $showingInspector) {
            NavigationStack { inspector }
                .inspectorColumnWidth(min: 260, ideal: 300, max: 420)
                .toolbar {
                    ToolbarItem { Spacer() }
                    ToolbarItem {
                        Button { showingInspector.toggle() } label: {
                            Label("Inspector", systemImage: "sidebar.trailing")
                        }
                        .help("Hide inspector")
                    }
                }
        }
        #endif
    }

    @ViewBuilder
    private func row(_ item: ShoppingListItem) -> some View {
        #if os(iOS)
        // A view link, not a value link: the Home stack's path only carries
        // its own routes and drops anything else.
        NavigationLink {
            ShoppingItemDetailView(
                itemId: item.id,
                onTogglePurchased: { toggle($0) },
                onDelete: { delete([$0.id]) }
            )
        } label: {
            ShoppingRowView(item: item) { toggle(item) }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button(role: .destructive) { delete([item.id]) } label: {
                Label("Delete", systemImage: "trash")
            }
        }
        .swipeActions(edge: .leading) {
            Button { toggle(item) } label: {
                Label(item.isPurchased ? "Not Purchased" : "Purchased",
                      systemImage: item.isPurchased ? "arrow.uturn.backward" : "checkmark")
            }
            .tint(.green)
        }
        .contextMenu { menu(for: [item.id]) }
        #else
        ShoppingRowView(item: item) { toggle(item) }
            .tag(item.id)
            .listRowSeparator(.hidden)
        #endif
    }

    @ViewBuilder
    private func menu(for ids: Set<String>) -> some View {
        let chosen = vm.items.filter { ids.contains($0.id) }
        if chosen.count == 1, let item = chosen.first {
            Button(item.isPurchased ? "Mark as Not Purchased" : "Mark Purchased",
                   systemImage: item.isPurchased ? "arrow.uturn.backward.circle" : "checkmark.circle") {
                toggle(item)
            }
            Button("Edit", systemImage: "pencil") { editing = item }
        }
        if !chosen.isEmpty {
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive) { delete(ids) }
        }
    }

    #if os(macOS)
    @ViewBuilder
    private var inspector: some View {
        if selection.count == 1, let id = selection.first, vm.item(withId: id) != nil {
            ShoppingItemDetailView(
                itemId: id,
                isInspector: true,
                onTogglePurchased: { toggle($0) },
                onDelete: { delete([$0.id]) }
            )
        } else {
            UnavailableStateView(
                title: selection.isEmpty ? "No Selection" : "\(selection.count) Items Selected",
                subtitle: selection.isEmpty ? "Select an item to see its details." : "Right-click for actions that apply to all of them.",
                systemImage: "cart"
            )
        }
    }
    #endif

    // MARK: Actions

    private func open(_ item: ShoppingListItem) {
        if item.isPurchased { showsPurchased = true }
        #if os(macOS)
        selection = [item.id]
        #endif
    }

    private func toggle(_ item: ShoppingListItem) {
        let gear = appState.gearVM
        UserAction.start {
            if item.isPurchased {
                await vm.unpurchase(item, gear: gear, context: modelContext)
                let undo: @MainActor () -> Void = {
                    UserAction.start {
                        if let current = vm.item(withId: item.id) {
                            await vm.purchase(current, gear: gear, context: modelContext)
                        }
                    }
                }
                appState.shoppingBanner = ActionBanner(
                    message: "Moved \(item.name) back to your list and removed it from Gear Inventory.",
                    systemImage: "arrow.uturn.backward.circle.fill",
                    actions: [.init(title: "Undo", perform: undo)]
                )
                undoManager?.registerAction("Mark as Not Purchased", undo: undo)
            } else {
                await vm.purchase(item, gear: gear, context: modelContext)
                let undo: @MainActor () -> Void = {
                    UserAction.start {
                        if let current = vm.item(withId: item.id) {
                            await vm.unpurchase(current, gear: gear, context: modelContext)
                        }
                    }
                }
                appState.shoppingBanner = ActionBanner(
                    message: "Added \(item.name) to Gear Inventory.",
                    systemImage: "shippingbox.fill",
                    actions: [.init(title: "Undo", perform: undo)]
                )
                undoManager?.registerAction("Mark Purchased", undo: undo)
            }
        }
    }

    private func delete(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        selection.subtract(ids)
        UserAction.start {
            let removed = await vm.delete(ids: ids, context: modelContext)
            guard !removed.isEmpty else { return }
            let undo: @MainActor () -> Void = {
                UserAction.start { await vm.restore(removed, context: modelContext) }
            }
            appState.shoppingBanner = .undo(
                removed.count == 1 ? "Deleted \(removed[0].name)." : "Deleted \(removed.count) items.",
                perform: undo
            )
            undoManager?.registerAction(removed.count == 1 ? "Delete Item" : "Delete \(removed.count) Items", undo: undo)
        }
    }

    private func clearPurchased() {
        UserAction.start {
            let removed = await vm.clearPurchased(context: modelContext)
            guard !removed.isEmpty else { return }
            let undo: @MainActor () -> Void = {
                UserAction.start { await vm.restore(removed, context: modelContext) }
            }
            appState.shoppingBanner = .undo(
                removed.count == 1 ? "Cleared 1 purchased item." : "Cleared \(removed.count) purchased items.",
                perform: undo
            )
            undoManager?.registerAction("Clear Purchased", undo: undo)
        }
    }
}

/// A list row with a round checkbox, like Reminders.
struct ShoppingRowView: View {
    let item: ShoppingListItem
    let onToggle: () -> Void
    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onToggle) {
                Image(systemName: item.isPurchased ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(item.isPurchased ? Color.accentColor : Color.secondary)
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(.borderless)
            .accessibilityLabel(item.isPurchased ? "Mark as not purchased" : "Mark purchased")
            .accessibilityIdentifier("shopping_check_\(item.id)")

            RemoteImage(url: item.image, contentMode: .fill, cornerRadius: 8) {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(.tint.opacity(0.1))
                    .overlay { Image(systemName: "cart").foregroundStyle(.tint) }
            }
            .frame(width: 40, height: 40)

            VStack(alignment: .leading, spacing: 2) {
                Text(item.name)
                    .font(.body.weight(.medium))
                    .strikethrough(item.isPurchased, color: .secondary)
                    .foregroundStyle(item.isPurchased ? .secondary : .primary)
                    .lineLimit(2)
                let detail = [
                    item.displayWeight(in: weightUnit).trimmedNonEmpty,
                    item.quantity > 1 ? "×\(item.quantity)" : nil,
                ].compactMap { $0 }
                if !detail.isEmpty {
                    Text(detail.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            if let total = item.lineTotal {
                Text(ShoppingListItem.priceText(total))
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(item.isPurchased ? .secondary : .primary)
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("shopping_row_\(item.id)")
    }
}
