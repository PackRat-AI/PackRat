import SwiftData
import SwiftUI

/// Everything the user owns, once. See docs/features/gear-inventory.md.
///
/// iPhone and iPad: a list in collapsible category sections with swipe
/// actions, a full context menu, Edit for multi-select with bulk actions in
/// the bottom toolbar, and an Undo banner after a delete. Mac: a sortable
/// table with an inspector, right-click menu, Delete key, ⌘Z and ⌘N, and rows
/// that drag onto a pack in the sidebar.
struct GearInventoryView: View {
    @Environment(AppState.self) private var appState
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @Environment(\.undoManager) private var undoManager

    @State private var query = GearInventoryQuery()
    @State private var selection = Set<String>()
    @State private var collapsed = Set<String>()
    @State private var showingAddFlow = false
    @State private var manualDraft: GearItem?
    @State private var editing: GearItem?
    @State private var packTarget: PackTarget?
    @State private var showingCategoryPrompt = false
    @State private var bulkCategory = ""
    @State private var shownPackId: String?
    @AppStorage("gearInventory.sort") private var savedSort = GearSort.name.rawValue
    @AppStorage("gearInventory.ascending") private var savedAscending = true
    @AppStorage("gearInventory.groupByCategory") private var savedGrouping = true
    #if os(iOS)
    @State private var editMode: EditMode = .inactive
    #else
    @State private var tableSort = [KeyPathComparator(\GearRow.name)]
    @AppStorage("gearInventory.macSortColumn") private var savedColumn = GearRow.Column.name.rawValue
    @AppStorage("gearInventory.macSortAscending") private var savedColumnAscending = true
    @State private var showingInspector = true
    #endif

    private var vm: GearInventoryViewModel { appState.gearVM }
    private var packsVM: PacksViewModel { appState.packsVM }

    struct PackTarget: Identifiable {
        let id = UUID()
        let gear: [GearItem]
    }

    var body: some View {
        @Bindable var state = appState
        Group {
            if !authManager.isAuthenticated {
                GuestLimitedView(
                    "Sign In to Keep a Gear Inventory",
                    subtitle: "Keep everything you own in one place, with weights and categories ready for any pack. Your packs keep working without an account.",
                    systemImage: "shippingbox"
                )
            } else if !vm.hasLoaded {
                ProgressView("Loading your gear…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = vm.error, vm.items.isEmpty {
                ErrorView(error) { await vm.load(context: modelContext) }
            } else if vm.items.isEmpty {
                emptyState
            } else {
                inventory
            }
        }
        .navigationTitle("Gear Inventory")
        .task {
            guard authManager.isAuthenticated else { return }
            await vm.load(context: modelContext)
            if packsVM.packs.isEmpty { await packsVM.load(context: modelContext) }
        }
        .sheet(isPresented: $showingAddFlow) {
            AddGearFlow(viewModel: vm) { saved in reveal(saved) }
        }
        .sheet(item: $manualDraft) { draft in
            GearItemFormView(mode: .add(draft), viewModel: vm) { saved in reveal(saved) }
        }
        .sheet(item: $editing) { item in
            GearItemFormView(mode: .edit(item), viewModel: vm)
        }
        .sheet(item: $packTarget) { target in
            GearPackPickerSheet(gear: target.gear) { result, pack in
                packed(result, into: pack)
            }
        }
        .alert("Change Category", isPresented: $showingCategoryPrompt) {
            TextField("Category", text: $bulkCategory)
            Button("Change") { applyBulkCategory() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(selection.count == 1 ? "Move this item to another category." : "Move these \(selection.count) items to another category.")
        }
        .actionBanner($state.gearBanner)
        .packDestination($shownPackId, packs: packsVM)
        .onAppear {
            query.sort = GearSort(rawValue: savedSort) ?? .name
            query.ascending = savedAscending
            query.groupByCategory = savedGrouping
            #if os(macOS)
            let column = GearRow.Column(rawValue: savedColumn) ?? .name
            tableSort = [column.comparator(ascending: savedColumnAscending)]
            #endif
        }
        #if os(macOS)
        .onChange(of: appState.selectedGearId, initial: true) { _, id in
            guard let id, let item = vm.item(withId: id) else { return }
            appState.selectedGearId = nil
            reveal(item)
        }
        .onChange(of: vm.hasLoaded) { _, _ in
            guard let id = appState.selectedGearId, let item = vm.item(withId: id) else { return }
            appState.selectedGearId = nil
            reveal(item)
        }
        .onChange(of: tableSort) { _, sort in
            guard let first = sort.first, let column = GearRow.Column(first) else { return }
            savedColumn = column.rawValue
            savedColumnAscending = first.order == .forward
        }
        #endif
        .onChange(of: query.sort) { _, sort in savedSort = sort.rawValue }
        .onChange(of: query.ascending) { _, ascending in savedAscending = ascending }
        .onChange(of: query.groupByCategory) { _, grouping in savedGrouping = grouping }
    }

    // MARK: Empty

    private var emptyState: some View {
        UnavailableStateView(
            title: "Your Gear Closet",
            subtitle: "Keep everything you own in one place, with the weight and category that make packing for any trip quick.",
            systemImage: "shippingbox",
            accessibilityIdentifier: "gear_inventory_empty"
        ) {
            VStack(spacing: 10) {
                Button("Search the catalog") { showingAddFlow = true }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("gear_empty_search_catalog")
                Button("Add manually") { manualDraft = GearItem(name: "") }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("gear_empty_add_manually")
            }
        }
    }

    // MARK: Shared pieces

    private var summaryText: String {
        let summary = GearInventoryLogic.summary(of: vm.items)
        let items = summary.count == 1 ? "1 item" : "\(summary.count) items"
        return "\(items) (\(weightUnit.display(grams: summary.totalGrams)))"
    }

    private var categories: [String] {
        GearInventoryLogic.categories(in: vm.items, includingRetired: query.showsRetired)
    }

    private var filterChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                FilterChip(title: "All", isOn: query.categories.isEmpty) {
                    query.categories.removeAll()
                }
                ForEach(categories, id: \.self) { category in
                    FilterChip(title: category, isOn: query.categories.contains(category)) {
                        if query.categories.contains(category) {
                            query.categories.remove(category)
                        } else {
                            query.categories.insert(category)
                        }
                    }
                }
                Divider().frame(height: 20)
                FilterChip(title: "Retired", systemImage: "archivebox", isOn: query.showsRetired) {
                    query.showsRetired.toggle()
                    query.categories.removeAll()
                }
                .accessibilityIdentifier("gear_filter_retired")
            }
            .padding(.vertical, 4)
            .padding(.trailing, 16)
        }
    }

    private func packCount(_ item: GearItem) -> Int {
        GearInventoryLogic.packIds(for: item, packs: packsVM.packs).count
    }

    private func items(for ids: Set<String>) -> [GearItem] {
        vm.items.filter { ids.contains($0.id) }
    }

    @ViewBuilder
    private func menu(for ids: Set<String>) -> some View {
        let chosen = items(for: ids)
        if chosen.count == 1, let item = chosen.first {
            Button("Edit", systemImage: "pencil") { editing = item }
        }
        if !chosen.isEmpty {
            Button("Add to Pack", systemImage: "backpack") { addToPack(chosen) }
                .disabled(chosen.allSatisfy(\.isRetired))
        }
        if chosen.count == 1, let item = chosen.first {
            Button("Duplicate", systemImage: "plus.square.on.square") {
                manualDraft = GearItem(
                    name: item.name, category: item.category, brand: item.brand, weight: item.weight,
                    weightUnit: item.weightUnit, quantity: item.quantity, image: item.image,
                    notes: item.notes, catalogItemId: item.catalogItemId
                )
            }
        }
        if !chosen.isEmpty {
            Button("Change Category…", systemImage: "folder") { promptCategory(ids) }
            if chosen.allSatisfy(\.isRetired) {
                Button("Restore", systemImage: "arrow.uturn.backward") { setRetired(false, ids: ids) }
            } else {
                Button("Retire", systemImage: "archivebox") { setRetired(true, ids: ids) }
            }
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive) { delete(ids) }
        }
    }

    // MARK: Actions

    private func reveal(_ item: GearItem) {
        if item.isRetired != query.showsRetired { query.showsRetired = item.isRetired }
        if !query.categories.isEmpty, !query.categories.contains(item.displayCategory) {
            query.categories.removeAll()
        }
        collapsed.remove(item.displayCategory)
        #if os(macOS)
        selection = [item.id]
        #endif
    }

    private func addToPack(_ gear: [GearItem]) {
        let available = gear.filter { !$0.isRetired }
        guard !available.isEmpty else { return }
        packTarget = PackTarget(gear: available)
    }

    private func packed(_ result: GearPacking.Result, into pack: Pack) {
        var actions: [ActionBanner.Action] = []
        if !result.added.isEmpty {
            actions.append(.init(title: "Undo") {
                UserAction.start {
                    await GearPacking.undo(result, packId: pack.id, packs: packsVM, inventory: vm, context: modelContext)
                    appState.gearBanner = GearPacking.undoneBanner(for: result, packName: pack.name)
                }
            })
        }
        actions.append(.init(title: "View Pack") { shownPackId = pack.id })
        appState.gearBanner = ActionBanner(
            message: GearPacking.message(for: result, packName: pack.name),
            systemImage: result.added.isEmpty ? "info.circle.fill" : "checkmark.circle.fill",
            actions: actions
        )
        if !result.added.isEmpty {
            undoManager?.registerAction("Add to Pack") {
                UserAction.start {
                    await GearPacking.undo(result, packId: pack.id, packs: packsVM, inventory: vm, context: modelContext)
                    appState.gearBanner = GearPacking.undoneBanner(for: result, packName: pack.name)
                }
            }
        }
        exitSelection()
    }

    private func delete(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        let names = items(for: ids)
        let message = names.count == 1 ? "Deleted \(names[0].name)." : "Deleted \(names.count) items."
        selection.subtract(ids)
        exitSelection()
        UserAction.start {
            let removed = await vm.delete(ids: ids, context: modelContext)
            guard !removed.isEmpty else { return }
            let undo: @MainActor () -> Void = {
                UserAction.start { await vm.restore(removed, context: modelContext) }
            }
            appState.gearBanner = .undo(message, perform: undo)
            undoManager?.registerAction(removed.count == 1 ? "Delete Gear" : "Delete \(removed.count) Items", undo: undo)
        }
    }

    private func setRetired(_ retired: Bool, ids: Set<String>) {
        let before = items(for: ids)
        exitSelection()
        UserAction.start {
            await vm.update(ids: ids, context: modelContext) { $0.status = retired ? .retired : .active }
            let undo: @MainActor () -> Void = {
                UserAction.start {
                    for item in before { await vm.update(item, context: modelContext) }
                }
            }
            let noun = before.count == 1 ? before[0].name : "\(before.count) items"
            appState.gearBanner = ActionBanner(
                message: retired ? "Retired \(noun)." : "Restored \(noun).",
                systemImage: retired ? "archivebox.fill" : "arrow.uturn.backward.circle.fill",
                actions: [.init(title: "Undo", perform: undo)]
            )
            undoManager?.registerAction(retired ? "Retire" : "Restore", undo: undo)
        }
    }

    private func promptCategory(_ ids: Set<String>) {
        selection = ids
        let current = Set(items(for: ids).map(\.displayCategory))
        bulkCategory = current.count == 1 && current.first != GearItem.uncategorized ? (current.first ?? "") : ""
        showingCategoryPrompt = true
    }

    private func applyBulkCategory() {
        let category = bulkCategory.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !category.isEmpty else { return }
        let ids = selection
        let before = items(for: ids)
        exitSelection()
        UserAction.start {
            await vm.update(ids: ids, context: modelContext) { $0.category = category }
            let undo: @MainActor () -> Void = {
                UserAction.start {
                    for item in before { await vm.update(item, context: modelContext) }
                }
            }
            appState.gearBanner = ActionBanner(
                message: "Moved to \(category).",
                systemImage: "folder.fill",
                actions: [.init(title: "Undo", perform: undo)]
            )
            undoManager?.registerAction("Change Category", undo: undo)
        }
    }

    private func exitSelection() {
        #if os(iOS)
        withAnimation {
            editMode = .inactive
            selection.removeAll()
        }
        #endif
    }

    // MARK: Platform layouts

    @ViewBuilder
    private var inventory: some View {
        #if os(iOS)
        phoneList
        #else
        macTable
        #endif
    }

    #if os(iOS)
    private var visibleSections: [GearSection] { query.sections(vm.items) }

    private var phoneList: some View {
        List(selection: $selection) {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Text(summaryText)
                        .font(.title3.weight(.semibold))
                        .accessibilityIdentifier("gear_inventory_summary")
                    filterChips
                }
                .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 0))
                .selectionDisabled()
            }

            let sections = visibleSections
            if sections.isEmpty {
                Section {
                    Text(query.showsRetired ? "No retired gear." : "No gear matches.")
                        .foregroundStyle(.secondary)
                        .selectionDisabled()
                }
            }
            ForEach(sections) { section in
                Section {
                    if !collapsed.contains(section.category) {
                        ForEach(section.items) { item in
                            // A view link, not a value link: the Home stack's path
                            // only carries its own routes and drops anything else.
                            NavigationLink {
                                detail(for: item.id)
                            } label: {
                                GearRowView(item: item, packCount: packCount(item))
                            }
                            .tag(item.id)
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) { delete([item.id]) } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                            }
                            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                if !item.isRetired {
                                    Button { addToPack([item]) } label: {
                                        Label("Add to Pack", systemImage: "backpack")
                                    }
                                    .tint(.accentColor)
                                }
                            }
                            .contextMenu { menu(for: [item.id]) }
                        }
                    }
                } header: {
                    if query.groupByCategory {
                        sectionHeader(section)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .environment(\.editMode, $editMode)
        .searchable(text: $query.searchText, prompt: "Search gear")
        .refreshable { await vm.load(context: modelContext) }
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if editMode == .inactive {
                    sortMenu
                    Button { showingAddFlow = true } label: {
                        Label("Add Gear", systemImage: "plus")
                    }
                    .accessibilityIdentifier("gear_inventory_add")
                }
                // The list carries this view's own edit mode, which a toolbar
                // EditButton (outside the list's environment) would not see.
                Button(editMode == .active ? "Done" : "Select") {
                    withAnimation {
                        if editMode == .active {
                            editMode = .inactive
                            selection.removeAll()
                        } else {
                            editMode = .active
                        }
                    }
                }
                .fontWeight(editMode == .active ? .semibold : .regular)
                .accessibilityIdentifier("gear_inventory_select")
            }
            if editMode == .active {
                ToolbarItemGroup(placement: .bottomBar) {
                    let ids = selection
                    let chosen = items(for: ids)
                    Button("Add to Pack") { addToPack(chosen) }
                        .disabled(chosen.isEmpty || chosen.allSatisfy(\.isRetired))
                    Spacer()
                    Button("Category") { promptCategory(ids) }
                        .disabled(ids.isEmpty)
                    Spacer()
                    if !chosen.isEmpty, chosen.allSatisfy(\.isRetired) {
                        Button("Restore") { setRetired(false, ids: ids) }
                    } else {
                        Button("Retire") { setRetired(true, ids: ids) }
                            .disabled(ids.isEmpty)
                    }
                    Spacer()
                    Button("Delete", role: .destructive) { delete(ids) }
                        .disabled(ids.isEmpty)
                }
            }
        }
    }

    private func detail(for id: String) -> some View {
        GearItemDetailView(
            gearId: id,
            viewModel: vm,
            packsViewModel: packsVM,
            onAddToPack: { addToPack([$0]) },
            onDelete: { delete([$0.id]) }
        )
    }

    private func sectionHeader(_ section: GearSection) -> some View {
        Button {
            withAnimation(.snappy) {
                if collapsed.contains(section.category) {
                    collapsed.remove(section.category)
                } else {
                    collapsed.insert(section.category)
                }
            }
        } label: {
            HStack(spacing: 6) {
                Text(section.category)
                Spacer()
                Text("\(section.count == 1 ? "1 item" : "\(section.count) items") (\(weightUnit.display(grams: section.totalGrams)))")
                    .monospacedDigit()
                    .textCase(nil)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .rotationEffect(.degrees(collapsed.contains(section.category) ? 0 : 90))
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(section.category), \(section.count) items")
        .accessibilityHint(collapsed.contains(section.category) ? "Shows this category." : "Hides this category.")
    }

    private var sortMenu: some View {
        Menu {
            Picker("Sort By", selection: Binding(
                get: { query.sort },
                set: { sort in
                    query.sort = sort
                    query.ascending = sort.defaultAscending
                }
            )) {
                ForEach(GearSort.allCases) { Text($0.label).tag($0) }
            }
            Toggle("Group by Category", isOn: $query.groupByCategory)
        } label: {
            Label("Sort", systemImage: "arrow.up.arrow.down")
        }
        .accessibilityIdentifier("gear_inventory_sort")
    }
    #endif

    #if os(macOS)
    private var rows: [GearRow] {
        query.apply(vm.items)
            .map { GearRow(gear: $0, packCount: packCount($0)) }
            .sorted(using: tableSort)
    }

    private var macTable: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text(summaryText)
                    .font(.headline)
                    .accessibilityIdentifier("gear_inventory_summary")
                filterChips
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            Divider()
            Table(of: GearRow.self, selection: $selection, sortOrder: $tableSort) {
                TableColumn("Name", value: \.name) { row in
                    HStack(spacing: 8) {
                        GearThumbnail(item: row.gear, size: 24)
                        Text(row.name)
                        if row.gear.isRetired {
                            Text("Retired").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                .width(min: 180, ideal: 260)
                TableColumn("Category", value: \.category)
                    .width(min: 100, ideal: 140)
                TableColumn("Brand", value: \.brand)
                    .width(min: 80, ideal: 120)
                TableColumn("Weight", value: \.grams) { row in
                    Text(row.gear.weight > 0 ? weightUnit.display(grams: row.grams) : "—")
                        .monospacedDigit()
                }
                .width(min: 70, ideal: 90)
                TableColumn("Qty", value: \.quantity) { row in
                    Text("\(row.quantity)").monospacedDigit()
                }
                .width(min: 40, ideal: 50)
                TableColumn("Packs", value: \.packCount) { row in
                    Text(row.packCount == 0 ? "—" : "\(row.packCount)").monospacedDigit()
                }
                .width(min: 50, ideal: 60)
            } rows: {
                ForEach(rows) { row in
                    TableRow(row)
                        .draggable(GearDragPayload.encode(dragIds(for: row.id)))
                }
            }
            .contextMenu(forSelectionType: String.self) { ids in
                menu(for: ids)
            } primaryAction: { ids in
                if ids.count == 1, let item = items(for: ids).first { editing = item }
            }
            .onDeleteCommand { delete(selection) }
            .overlay {
                if rows.isEmpty {
                    Text(query.showsRetired ? "No retired gear." : "No gear matches.")
                        .foregroundStyle(.secondary)
                }
            }
        }
        // Search and actions sit before .inspector so they stay over the
        // table they act on rather than drifting over the inspector.
        .searchable(text: $query.searchText, placement: .toolbar, prompt: "Search gear")
        .toolbar {
            ToolbarItem {
                Button { showingAddFlow = true } label: {
                    Label("Add Gear", systemImage: "plus")
                }
                .keyboardShortcut("n", modifiers: .command)
                .help("Add gear (⌘N)")
                .accessibilityIdentifier("gear_inventory_add")
            }
            if !showingInspector {
                ToolbarItem {
                    Button { showingInspector = true } label: {
                        Label("Inspector", systemImage: "sidebar.trailing")
                    }
                    .help("Show inspector")
                }
            }
        }
        // The toggle is declared inside the inspector so it sits in the
        // toolbar section above the inspector (WWDC23 "Inspectors in SwiftUI").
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
    }

    private func dragIds(for id: String) -> [String] {
        selection.contains(id) ? Array(selection) : [id]
    }

    @ViewBuilder
    private var inspector: some View {
        if selection.count == 1, let id = selection.first, vm.item(withId: id) != nil {
            GearItemDetailView(
                gearId: id,
                viewModel: vm,
                packsViewModel: packsVM,
                isInspector: true,
                onAddToPack: { addToPack([$0]) },
                onDelete: { delete([$0.id]) }
            )
        } else if selection.count > 1 {
            UnavailableStateView(
                title: "\(selection.count) Items Selected",
                subtitle: "Right-click for actions that apply to all of them.",
                systemImage: "square.stack.3d.up"
            )
        } else {
            UnavailableStateView(
                title: "No Selection",
                subtitle: "Select gear to see its details.",
                systemImage: "shippingbox"
            )
        }
    }
    #endif
}

/// A table row for the Mac, with every sortable column as a stored value.
struct GearRow: Identifiable {
    let gear: GearItem
    let packCount: Int
    var id: String { gear.id }
    var name: String { gear.name }
    var category: String { gear.displayCategory }
    var brand: String { gear.brand ?? "" }
    var grams: Double { gear.totalWeightInGrams }
    var quantity: Int { gear.quantity }

    #if os(macOS)
    /// The sortable table columns, so the chosen column survives leaving the screen.
    enum Column: String {
        case name, category, brand, weight, quantity, packs

        init?(_ comparator: KeyPathComparator<GearRow>) {
            let path = comparator.keyPath
            let match = Self.all.first { $0.comparator(ascending: true).keyPath == path }
            guard let match else { return nil }
            self = match
        }

        static let all: [Column] = [.name, .category, .brand, .weight, .quantity, .packs]

        func comparator(ascending: Bool) -> KeyPathComparator<GearRow> {
            let order: SortOrder = ascending ? .forward : .reverse
            switch self {
            case .name: return KeyPathComparator(\GearRow.name, order: order)
            case .category: return KeyPathComparator(\GearRow.category, order: order)
            case .brand: return KeyPathComparator(\GearRow.brand, order: order)
            case .weight: return KeyPathComparator(\GearRow.grams, order: order)
            case .quantity: return KeyPathComparator(\GearRow.quantity, order: order)
            case .packs: return KeyPathComparator(\GearRow.packCount, order: order)
            }
        }
    }
    #endif
}

/// What a gear row carries when dragged onto a pack: the dragged ids behind
/// a prefix, so a pack ignores ordinary text dropped on it.
enum GearDragPayload {
    static let prefix = "packrat-gear:"

    static func encode(_ ids: [String]) -> String { prefix + ids.joined(separator: ",") }

    static func decode(_ value: String) -> [String] {
        guard value.hasPrefix(prefix) else { return [] }
        return value.dropFirst(prefix.count).split(separator: ",").map(String.init)
    }
}

struct GearRowView: View {
    let item: GearItem
    let packCount: Int
    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        HStack(spacing: 12) {
            GearThumbnail(item: item)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name)
                    .font(.body.weight(.medium))
                    .lineLimit(2)
                let detail = [item.brand?.trimmedNonEmpty, item.weight > 0 ? item.displayWeight(in: weightUnit) : nil]
                    .compactMap { $0 }
                if !detail.isEmpty {
                    Text(detail.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 3) {
                if item.quantity > 1 {
                    Text("×\(item.quantity)")
                        .font(.subheadline.weight(.semibold))
                        .monospacedDigit()
                }
                if packCount > 0 {
                    Label(packCount == 1 ? "1 pack" : "\(packCount) packs", systemImage: "backpack")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .labelStyle(.titleAndIcon)
                }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("gear_row_\(item.id)")
    }
}

/// A selectable capsule for a filter row.
struct FilterChip: View {
    let title: String
    var systemImage: String?
    let isOn: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if let systemImage { Image(systemName: systemImage) }
                Text(title)
            }
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(isOn ? Color.accentColor : Color.secondary.opacity(0.12), in: Capsule())
            .foregroundStyle(isOn ? Color.white : Color.primary)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// Pack picker for owned gear, as a sheet: half height, checkmarks on packs
/// that already carry it.
struct GearPackPickerSheet: View {
    let gear: [GearItem]
    let onAdded: (GearPacking.Result, Pack) -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @State private var isAdding = false

    var body: some View {
        NavigationStack {
            PackPickerView(
                packsViewModel: appState.packsVM,
                alreadyHolds: { pack in
                    gear.allSatisfy { GearInventoryLogic.isInPack($0, items: pack.activeItems) }
                },
                footnote: gear.count == 1
                    ? "It joins the pack linked to your inventory item."
                    : "They join the pack linked to your inventory items."
            ) { pack in
                guard !isAdding else { return }
                isAdding = true
                UserAction.start {
                    let result = await GearPacking.add(
                        gear, to: pack.id, packs: appState.packsVM, inventory: appState.gearVM, context: modelContext
                    )
                    onAdded(result, pack)
                    dismiss()
                }
            }
            .disabled(isAdding)
            .navigationTitle(gear.count == 1 ? "Add to Pack" : "Add \(gear.count) Items to Pack")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .formSheetSize(minWidth: 440, minHeight: 480)
    }
}
