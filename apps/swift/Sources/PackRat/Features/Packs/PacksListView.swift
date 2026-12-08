import SwiftUI
import SwiftData

struct PacksListView: View {
    @Bindable var viewModel: PacksViewModel
    @Binding var selectedId: String?
    @State private var showingCreateSheet = false
    @State private var showingRecentPacks = false
    @State private var needsRefresh = false
    @State private var isExplore = false
    @State private var selectedCategory: PackCategory? = nil
    @State private var packPendingDeletion: Pack?
    @State private var showingDeleteConfirmation = false
    @State private var duplicateRequest: Pack?
    /// Compact iOS: a duplicated pack pushed onto this stack.
    @State private var openedCopyId: String?
    @Environment(\.modelContext) private var modelContext
    @Environment(AppState.self) private var appState
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    private var isCompact: Bool { horizontalSizeClass == .compact }
    #else
    private var isCompact: Bool { false }
    #endif

    /// Explore arrives already filtered by the server, across every public
    /// pack; My Packs is filtered here, on the packs already on device.
    private var displayedPacks: [Pack] {
        if isExplore { return viewModel.publicPacks }
        let base = viewModel.filteredPacks
        guard let cat = selectedCategory else { return base }
        return base.filter { $0.category == cat }
    }

    private var isLoadingPublic: Bool { viewModel.isLoadingPublic }

    private var isRefreshingShownList: Bool {
        isExplore ? isLoadingPublic && !viewModel.publicPacks.isEmpty : viewModel.isLoading && !viewModel.packs.isEmpty
    }

    /// Everything that decides which Explore results to show.
    private struct ExploreTaskKey: Equatable {
        let isExplore: Bool
        let query: PacksViewModel.ExploreQuery
    }

    private var exploreTaskKey: ExploreTaskKey {
        ExploreTaskKey(
            isExplore: isExplore,
            query: .init(search: viewModel.searchText, category: selectedCategory)
        )
    }

    private var recentButton: some View {
        Button("Recent", systemImage: "clock") {
            showingRecentPacks = true
        }
        .accessibilityIdentifier("packs_recent_button")
    }

    var body: some View {
        VStack(spacing: 0) {
            categoryFilterBar

            Group {
                if viewModel.isLoading && viewModel.packs.isEmpty && !viewModel.isCacheLoaded && !isExplore {
                    ProgressView("Loading packs…").frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = viewModel.error, viewModel.packs.isEmpty, !isExplore {
                    ErrorView(error, retry: { await viewModel.load(context: modelContext) })
                } else if isExplore && isLoadingPublic && viewModel.publicPacks.isEmpty {
                    ProgressView("Loading…").frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if displayedPacks.isEmpty && !viewModel.searchText.isEmpty {
                    ContentUnavailableView.search(text: viewModel.searchText)
                        .accessibilityIdentifier("packs_search_empty_state")
                } else if displayedPacks.isEmpty && !isExplore {
                    EmptyStateView(
                        "No Packs Yet",
                        subtitle: "Create your first pack to start tracking gear weight",
                        systemImage: "backpack",
                        actionLabel: "New Pack",
                        accessibilityIdentifier: "packs_empty_state",
                        action: { showingCreateSheet = true }
                    )
                } else if displayedPacks.isEmpty && isExplore {
                    EmptyStateView(
                        "No Public Packs",
                        subtitle: "No packs match your filter",
                        systemImage: "globe",
                        accessibilityIdentifier: "packs_public_empty_state"
                    )
                } else {
                    packList
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(.background)
        .navigationTitle("Packs")
        .searchable(text: $viewModel.searchText, prompt: "Search packs")
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if !isExplore {
                    Button("New Pack", systemImage: "plus") { showingCreateSheet = true }
                        .accessibilityIdentifier("packs_new_pack_button")
                        #if os(iOS)
                        // On Mac the File menu's New Pack owns ⌘N.
                        .keyboardShortcut("n", modifiers: .command)
                        #endif
                }
                // Only a refresh over a list already on screen; a first load
                // shows its own spinner in the column.
                if isRefreshingShownList {
                    ProgressView().toolbarSpinnerSize()
                }
            }
            // A Mac puts secondary actions at the leading edge of the column's
            // toolbar; Recent belongs with the other actions on the trailing side.
            #if os(macOS)
            ToolbarItem(placement: .primaryAction) { recentButton }
            #else
            ToolbarItem(placement: .secondaryAction) { recentButton }
            #endif
        }
        .task { await viewModel.load(context: modelContext) }
        .userRefreshable {
            if isExplore { await loadPublic() }
            else { await viewModel.load(context: modelContext) }
        }
        .onChange(of: isExplore) { _, _ in
            selectedCategory = nil
        }
        // Explore's search and category run on the server. Typing is debounced;
        // a new keystroke or filter cancels the pending load.
        .task(id: exploreTaskKey) {
            guard isExplore else { return }
            let query = exploreTaskKey.query.normalized
            guard query != viewModel.loadedExploreQuery else { return }
            if let loaded = viewModel.loadedExploreQuery, loaded.search != query.search {
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
            }
            await loadPublic()
        }
        .sheet(isPresented: $showingCreateSheet) {
            PackFormView(viewModel: viewModel)
        }
        // A "Start Pack" tap elsewhere routes here and asks for the create sheet.
        // Handled on appear *and* on change so it works whether this view is
        // being built fresh or is already mounted behind another tab.
        .onAppear { consumePackCreationRequest() }
        .onChange(of: appState.isPackCreationRequested) { _, requested in
            if requested { consumePackCreationRequest() }
        }
        .navigationDestination(isPresented: $showingRecentPacks) {
            RecentPacksView(packs: viewModel.packs)
        }
        .navigationDestination(item: $openedCopyId) { id in
            if let pack = viewModel.pack(withId: id) {
                PackDetailView(pack: pack, viewModel: viewModel)
            }
        }
        .duplicatesPacks(request: $duplicateRequest, viewModel: viewModel) { copy in
            openDuplicatedPack(copy.id, afterPop: false)
        }
        // A duplicate made from a pack's own screen hands the copy over here.
        .onAppear { consumeDuplicatedPack() }
        .onChange(of: appState.duplicatedPackId) { _, id in
            if id != nil { consumeDuplicatedPack() }
        }
        .focusedSceneValue(\.newPackAction, $showingCreateSheet)
        .focusedSceneValue(\.refreshAction, $needsRefresh)
        .onChange(of: needsRefresh) { _, new in
            if new { UserAction.start { await viewModel.load(context: modelContext) }; needsRefresh = false }
        }
    }

    // MARK: - Category Filter Bar

    private var categoryFilterBar: some View {
        VStack(spacing: 8) {
            // `.labelsHidden()` on both: on macOS a Picker renders its title as
            // a leading label, and in a narrow list column that label is what
            // AppKit compresses first — "View" wrapped to "Vie/w" rather than
            // the control giving up width. The segments and the trailing value
            // text already name the control, so the title is redundant on
            // screen; it stays as the accessibility label.
            Picker("View", selection: $isExplore) {
                Label("My Packs", systemImage: "person.fill").tag(false)
                    .accessibilityIdentifier("packs_mode_my_packs")
                Label("Explore", systemImage: "globe").tag(true)
                    .accessibilityIdentifier("packs_mode_explore")
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .accessibilityIdentifier("packs_mode_picker")

            HStack {
                Picker("Category", selection: $selectedCategory) {
                    Label("All", systemImage: "line.3.horizontal.decrease.circle")
                        .tag(nil as PackCategory?)
                    ForEach(PackCategory.allCases, id: \.self) { cat in
                        Label(cat.label, systemImage: cat.symbol)
                            .tag(Optional(cat))
                    }
                }
                .pickerStyle(.menu)
                .labelsHidden()
                .accessibilityIdentifier("packs_category_filter")

                Spacer()

                #if !os(macOS)
                // A Mac menu picker already shows its value.
                Text(selectedCategory?.label ?? "All")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                #endif
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.bar)
    }

    // MARK: - Pack Row

    @ViewBuilder
    private func packRow(_ pack: Pack) -> some View {
        if isCompact {
            NavigationLink {
                PackDetailView(pack: pack, viewModel: viewModel)
            } label: {
                PackRowView(pack: pack)
            }
        } else {
            PackRowView(pack: pack)
        }
    }

    /// Compact iOS navigates by pushing from `packRow`'s `NavigationLink`, so the
    /// list must not also track a selection — the tapped row would stay rendered
    /// in its selected (gray) state after the pop back. Selection is only
    /// meaningful on the split-view layouts, where it drives the detail pane.
    private var listSelection: Binding<String?>? {
        isCompact ? nil : $selectedId
    }

    private var packList: some View {
        List(selection: listSelection) {
            ForEach(displayedPacks) { pack in
                packRow(pack)
                    .contextMenu {
                        #if os(macOS)
                        OpenWindowButton(id: "pack", value: pack.id, label: "Open in New Window")
                        Divider()
                        #endif
                        if isExplore {
                            duplicateButton(pack)
                        }
                        if !isExplore {
                            Button("Delete", systemImage: "trash", role: .destructive) {
                                requestDelete(pack)
                            }
                        }
                    }
                    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                        if !isExplore {
                            Button("Delete", systemImage: "trash", role: .destructive) {
                                requestDelete(pack)
                            }
                            .accessibilityIdentifier("pack_delete_button_\(pack.id)")
                        }
                        if isExplore {
                            duplicateButton(pack)
                                .tint(.accentColor)
                        }
                    }
                    .task {
                        if pack.id == displayedPacks.last?.id, !isExplore {
                            await viewModel.loadMore()
                        }
                    }
                    .onAppear {
                        // Not `.task`: scrolling the row away would cancel the
                        // page request it started.
                        guard isExplore else { return }
                        Task { await viewModel.loadMorePublicPacksIfNeeded(current: pack) }
                    }
            }
            if isExplore && viewModel.isLoadingMorePublic {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .listRowSeparator(.hidden)
                    .selectionDisabled()
                    .accessibilityIdentifier("packs_public_loading_more")
            }
        }
        .accessibilityIdentifier(isExplore ? "packs_public_list" : "packs_list")
        // Buttons must be bare `Button`s: applying a modifier such as
        // `.accessibilityIdentifier` wraps one in `ModifiedContent`, which the
        // alert builder no longer treats as an alert action — the alert then
        // degrades into a clipped popover with the extra buttons dropped.
        // Matches the working sign-out alert in ProfileView.
        .alert(deletePackAlertTitle, isPresented: $showingDeleteConfirmation) {
            Button("Delete", role: .destructive) {
                if let pack = packPendingDeletion { deletePack(pack) }
            }
            Button("Cancel", role: .cancel) { packPendingDeletion = nil }
        } message: {
            Text(deletePackAlertMessage)
        }
    }

    private var deletePackAlertTitle: String {
        "Delete \(packPendingDeletion?.name ?? "Pack")?"
    }

    private var deletePackAlertMessage: String {
        guard let pack = packPendingDeletion else { return "" }
        let count = pack.itemCount
        return "\"\(pack.name)\" and its \(count) item\(count == 1 ? "" : "s") will be deleted. This cannot be undone."
    }

    /// Captures the row that requested deletion, then presents the alert.
    private func requestDelete(_ pack: Pack) {
        packPendingDeletion = pack
        showingDeleteConfirmation = true
    }

    /// Opens the create sheet if another screen asked for it, then clears the
    /// request so returning to this tab later does not reopen the sheet.
    private func consumePackCreationRequest() {
        guard appState.isPackCreationRequested else { return }
        appState.isPackCreationRequested = false
        // Explore shows other people's packs; creating from there would be
        // confusing, so land the user on their own list first.
        isExplore = false
        showingCreateSheet = true
    }

    // MARK: - Duplicate

    private func duplicateButton(_ pack: Pack) -> some View {
        Button("Duplicate", systemImage: "plus.square.on.square") {
            duplicateRequest = pack
        }
        .accessibilityIdentifier("pack_duplicate_button_\(pack.id)")
    }

    private func consumeDuplicatedPack() {
        guard let id = appState.duplicatedPackId else { return }
        appState.duplicatedPackId = nil
        openDuplicatedPack(id, afterPop: true)
    }

    /// Lands on My Packs with the copy open. On compact iOS the copy is pushed;
    /// `afterPop` waits out the pop of the pack it was copied from first, since
    /// a push started mid-pop is dropped.
    private func openDuplicatedPack(_ id: String, afterPop: Bool) {
        isExplore = false
        if isCompact {
            if afterPop {
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(450))
                    openedCopyId = id
                }
            } else {
                openedCopyId = id
            }
        } else {
            selectedId = id
        }
    }

    // MARK: - Delete

    private func deletePack(_ pack: Pack) {
        packPendingDeletion = nil
        UserAction.start {
            // Deleting never fails at the call site — an unreachable server queues the
            // delete for replay. Failures surface in Settings → Sync.
            await viewModel.deletePack(pack.id, context: modelContext)
            if selectedId == pack.id { selectedId = nil }
        }
    }

    // MARK: - Public Packs

    /// Loads Explore's first page for the search and category on screen.
    private func loadPublic() async {
        viewModel.exploreQuery = exploreTaskKey.query
        await viewModel.loadPublicPacks()
    }
}

private struct PackRowView: View {
    let pack: Pack

    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(pack.name)
                    .font(.headline)
                    .lineLimit(2)
                    .layoutPriority(1)
                Spacer()
                if let total = pack.totalWeight, total > 0 {
                    Text(pack.formattedWeight(total, in: weightUnit))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(.fill.tertiary, in: Capsule())
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
            HStack(spacing: 8) {
                if let cat = pack.category {
                    Label(cat.label, systemImage: cat.symbol)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Text("\(pack.itemCount) item\(pack.itemCount == 1 ? "" : "s")")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                if pack.isPublic == true {
                    Image(systemName: "globe").font(.caption2).foregroundStyle(.tint)
                }
            }
            .lineLimit(1)
        }
        .padding(.vertical, 2)
    }
}
