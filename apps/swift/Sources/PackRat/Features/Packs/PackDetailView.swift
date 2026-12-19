import SwiftUI
import Charts
import Collections
import SwiftData

struct PackDetailView: View {
    let pack: Pack
    @Bindable var viewModel: PacksViewModel

    /// `startInPackingMode` opens straight onto the checklist — used when a trip
    /// sends the user to pack for it.
    init(pack: Pack, viewModel: PacksViewModel, startInPackingMode: Bool = false) {
        self.pack = pack
        self.viewModel = viewModel
        _isPackingMode = State(initialValue: startInPackingMode)
    }

    @State private var showingEditSheet = false
    @State private var showingAddItemSheet = false
    @State private var showingGapAnalysis = false
    @State private var showingWeightAnalysis = false
    @State private var showingAskAI = false
    @State private var showingCatalogBrowser = false
    @State private var showingGearPicker = false
    @State private var showingItemsScan = false
    @State private var editingItem: PackItem?
    @State private var detailItem: PackItem?
    @State private var error: String?
    @State private var dropTargetCategory: String?
    @State private var triggerShare = false
    @State private var showingShareSheet = false
    @State private var itemPendingDeletion: PackItem?
    @State private var showingDeleteConfirmation = false
    /// Separate from `showingDeleteConfirmation`, which is the *item* alert — the two
    /// can never be presented together, but sharing one flag would make the alert
    /// builder ambiguous about what is being deleted.
    @State private var showingDeletePackConfirmation = false
    @State private var showingMembers = false
    @State private var isCopying = false
    @State private var sharedAlert: FeedAlert?
    /// Close the pack once the user has read why it is gone.
    @State private var closesAfterAlert = false
    private var sharedStore = SharedPacksStore.shared
    @Environment(\.dismiss) private var dismiss
    /// Absent in a standalone Mac pack window, which has no Packs list.
    @Environment(AppState.self) private var appState: AppState?
    #if os(macOS)
    @Environment(\.openWindow) private var openWindow
    #endif
    @State private var duplicateRequest: Pack?
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var statusMessage: String?
    /// iOS: the bar shows the pack's name only once the wrapping title at the
    /// top of the page has scrolled away, so a long name is never cut off.
    @State private var showsBarTitle = false

    // MARK: Packing mode

    @State private var isPackingMode = false
    @State private var packingFilter: PackingFilter = .all
    private var packingStore = PackingModeStore.shared

    enum PackingFilter: String, CaseIterable, Identifiable {
        case all, unpacked, packed
        var id: String { rawValue }
        var label: String {
            switch self {
            case .all:      return "All"
            case .unpacked: return "Unpacked"
            case .packed:   return "Packed"
            }
        }
    }

    private var currentPack: Pack {
        viewModel.packs.first { $0.id == pack.id }
            ?? viewModel.sharedPacks.first { $0.id == pack.id }
            ?? pack
    }

    private var items: [PackItem] { currentPack.activeItems }

    /// Someone else's pack — opened from Explore or a shared link — is never in
    /// the user's own list. It can be browsed, weighed and shared, not changed.
    private var isOwnPack: Bool {
        viewModel.packs.contains { $0.id == pack.id }
    }

    // MARK: Shared packs

    /// The pack's members, once loaded. Nil when shared packs are off.
    private var membership: PackMembers? {
        SharedPacksStore.isAvailable ? sharedStore.members[pack.id] : nil
    }

    /// The user's role in a pack someone else shares with them.
    private var sharedRole: PackRole? {
        guard !isOwnPack, let role = membership?.myRole, role != .owner else { return nil }
        return role
    }

    private var isMember: Bool { sharedRole != nil }

    /// The owner and Editors change items; Viewers and strangers only read.
    /// An Editor waits until the shared pack itself is loaded, since edits
    /// write through that copy.
    private var canEditItems: Bool {
        isOwnPack || (sharedRole == .editor && viewModel.sharedPacks.contains { $0.id == pack.id })
    }

    /// "Added by …" once the pack has other people in it.
    private func addedByLabel(for item: PackItem) -> String? {
        guard let membership, !membership.members.isEmpty, let userId = item.userId else { return nil }
        if userId == AccountScope.currentOwnerId { return "Added by you" }
        guard let person = membership.everyone.first(where: { $0.userId == userId }) else { return nil }
        return "Added by \(SharedPackFormat.firstName(person.name))"
    }

    /// Items after the packing-mode filter. Outside packing mode this is every
    /// item, so the normal browsing view is unaffected.
    private var visibleItems: [PackItem] {
        guard isPackingMode else { return items }
        switch packingFilter {
        case .all:
            return items
        case .packed:
            return items.filter { packingStore.isPacked($0.id, in: currentPack.id) }
        case .unpacked:
            return items.filter { !packingStore.isPacked($0.id, in: currentPack.id) }
        }
    }

    private var packedCount: Int {
        packingStore.packedCount(in: currentPack.id, among: items.map(\.id))
    }

    private var packingProgress: Double {
        guard !items.isEmpty else { return 0 }
        return Double(packedCount) / Double(items.count)
    }

    private var progressTint: Color {
        switch packingProgress {
        case 1...:      return .green
        case 0.5..<1:   return .blue
        default:        return .orange
        }
    }

    private var packShareURL: URL? {
        SharePackSheet.linkURL(for: currentPack.id)
    }

    /// The ways to add gear, shared by the toolbar's Add Item menu and the
    /// empty pack's button.
    @ViewBuilder
    private var addItemOptions: some View {
        if FeatureFlagStore.shared.isEnabled("enableGearInventory"), KeychainService.shared.sessionToken != nil {
            Button("From Gear Inventory", systemImage: "shippingbox") {
                showingGearPicker = true
            }
            .accessibilityIdentifier("pack_detail_add_from_gear")
        }

        Button("From Catalog", systemImage: "magnifyingglass") {
            showingCatalogBrowser = true
        }
        .accessibilityIdentifier("pack_detail_add_from_catalog")

        Button("New Item", systemImage: "square.and.pencil") {
            showingAddItemSheet = true
        }
        .accessibilityIdentifier("pack_detail_add_manually")

        Button("Scan Items from Photo", systemImage: "camera.viewfinder") {
            showingItemsScan = true
        }
        .accessibilityIdentifier("pack_detail_scan_photo")
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                #if os(iOS)
                Text(currentPack.name)
                    .font(.largeTitle.bold())
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal)
                    .accessibilityAddTraits(.isHeader)
                    .onGeometryChange(for: Bool.self) { proxy in
                        proxy.frame(in: .scrollView).maxY < 0
                    } action: { scrolledAway in
                        showsBarTitle = scrolledAway
                    }
                #endif

                if let membership, isMember || !membership.members.isEmpty {
                    membersRow(membership)
                        .padding(.horizontal)
                }

                if isPackingMode {
                    // "0 of 0 packed" at 0% is technically true and reads like a
                    // bug, so an empty pack gets the empty state instead of a
                    // progress card it cannot fill (#2696).
                    if !items.isEmpty {
                        packingHeader
                            .padding(.horizontal)
                    }
                } else {
                    VStack(spacing: 10) {
                        weightSummary
                        weightAnalysisLink
                    }
                    .padding(.horizontal)

                    PackWeightChart(pack: currentPack)

                    if packedCount > 0 {
                        packingResumeSummary
                            .padding(.horizontal)
                    }
                }

                if let error {
                    InlineErrorView(message: error)
                        .padding(.horizontal)
                }

                LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
                    let groups = OrderedDictionary(grouping: visibleItems, by: { $0.category ?? "Uncategorized" })
                    ForEach(groups.keys.elements, id: \.self) { category in
                        Section {
                            ForEach(groups[category] ?? []) { item in
                                PackItemRow(
                                    item: item,
                                    onEdit: { editingItem = item },
                                    // Keep the confirmation flow from
                                    // development rather than deleting inline.
                                    onDelete: { requestDelete(item) },
                                    onDetail: { detailItem = item },
                                    packingState: isPackingMode
                                        ? PackItemRow.PackingRowState(
                                            isPacked: packingStore.isPacked(item.id, in: currentPack.id),
                                            onTogglePacked: {
                                                packingStore.toggle(itemId: item.id, in: currentPack.id)
                                            }
                                          )
                                        : nil,
                                    isEditable: canEditItems,
                                    addedBy: addedByLabel(for: item)
                                )
                                Divider().padding(.leading)
                            }
                        } header: {
                            categoryHeader(category, groups: groups)
                        }
                    }

                    if items.isEmpty && !canEditItems {
                        EmptyStateView(
                            "No Items",
                            subtitle: "This pack has no items yet.",
                            systemImage: "archivebox"
                        )
                        .frame(minHeight: 200)
                    } else if items.isEmpty {
                        // Packing mode gets its own copy: the reason the screen
                        // is empty is different (nothing to check off, rather
                        // than nothing in the pack), and the way out is the same
                        // — add gear — so the action stays. See #2696.
                        let empty = EmptyPackPresentation(isPackingMode: isPackingMode)
                        // Same choices as the toolbar's Add Item menu: there is
                        // more than one way to add gear, so offer them all.
                        UnavailableStateView(
                            title: empty.title,
                            subtitle: empty.subtitle,
                            systemImage: empty.systemImage,
                            accessibilityIdentifier: empty.accessibilityIdentifier
                        ) {
                            Menu {
                                addItemOptions
                            } label: {
                                Text(empty.actionLabel)
                            }
                            .buttonStyle(.borderedProminent)
                            .accessibilityIdentifier("pack_empty_add_item_menu")
                        }
                        .frame(minHeight: 200)
                    } else if visibleItems.isEmpty {
                        // Packing filter matched nothing — distinct from an
                        // empty pack, so don't offer "Add Item" here.
                        EmptyStateView(
                            packingFilter == .packed ? "Nothing Packed Yet" : "Everything's Packed",
                            subtitle: packingFilter == .packed
                                ? "Check items off as you put them in your bag."
                                : "Every item in this pack is checked off. Nice.",
                            systemImage: packingFilter == .packed ? "circle" : "checkmark.circle.fill"
                        )
                        .frame(minHeight: 200)
                        .accessibilityIdentifier("pack_packing_filter_empty")
                    }
                }
            }
            .padding(.bottom)
            .readableWidth()
        }
        #if os(iOS)
        .navigationTitle(showsBarTitle ? currentPack.name : "")
        .navigationBarTitleDisplayMode(.inline)
        #else
        .navigationTitle(currentPack.name)
        #endif
        .toolbar {
            if isPackingMode {
                ToolbarItem(placement: .primaryAction) {
                    Button("Done") { exitPackingMode() }
                        .bold()
                        .accessibilityIdentifier("pack_detail_done_packing")
                }
            } else if isMember {
                memberToolbar
            } else if !isOwnPack {
                ToolbarItemGroup(placement: .primaryAction) {
                    Menu {
                        Button("Duplicate", systemImage: "plus.square.on.square") {
                            duplicateRequest = currentPack
                        }
                        .accessibilityIdentifier("pack_detail_duplicate")

                        Divider()

                        Button("Weight Analysis", systemImage: "chart.bar.fill") {
                            showingWeightAnalysis = true
                        }
                        .disabled(items.isEmpty)

                        if currentPack.isPublic == true, let shareURL = packShareURL {
                            ShareLink(item: shareURL) {
                                Label("Share", systemImage: "square.and.arrow.up")
                            }
                        }
                    } label: {
                        Label("More", systemImage: "ellipsis.circle")
                            .labelStyle(.iconOnly)
                    }
                    .accessibilityIdentifier("pack_detail_more_menu")
                    .accessibilityLabel("More")
                }
            } else {
                // One group rather than two separate ToolbarItems — these two
                // controls belong together and a group states that directly.
                ToolbarItemGroup(placement: .primaryAction) {
                    // A plain pull-down Menu: one tap opens it, every option is
                    // visible. Deliberately *not* a `primaryAction` menu — that
                    // variant hides the extra choices behind a long press, which
                    // nothing on screen advertises, so most users would only ever
                    // find "Add Manually". Expo shows the same three in a bottom
                    // sheet; a pull-down menu is the iOS-idiomatic equivalent.
                    Menu {
                        addItemOptions
                    } label: {
                        // .iconOnly matches the More menu below, so the two
                        // toolbar controls are declared consistently.
                        Label("Add Item", systemImage: "plus")
                            .labelStyle(.iconOnly)
                    }
                    .accessibilityIdentifier("pack_detail_add_item_button")
                    .accessibilityLabel("Add Item")

                    Menu {
                        Button("Ask AI", systemImage: "sparkles") {
                            showingAskAI = true
                        }
                        .accessibilityIdentifier("pack_detail_ask_ai")

                        // Deliberately enabled on an empty pack. A greyed-out
                        // control explains nothing; the packing screen opens and
                        // says why it is empty, matching how the rest of the app
                        // handles emptiness. See issue #2696.
                        Button("Start Packing", systemImage: "checklist") {
                            startPackingMode()
                        }
                        .accessibilityIdentifier("pack_detail_start_packing")

                        Divider()

                        Button("Weight Analysis", systemImage: "chart.bar.fill") {
                            showingWeightAnalysis = true
                        }

                        Button("Gap Analysis", systemImage: "sparkle.magnifyingglass") {
                            showingGapAnalysis = true
                        }
                        .disabled(items.isEmpty)

                        Button("Share…", systemImage: "square.and.arrow.up") {
                            showingShareSheet = true
                        }
                        .accessibilityIdentifier("pack_detail_share")

                        if SharedPacksStore.isAvailable {
                            Button("Share with People", systemImage: "person.2") {
                                showingMembers = true
                            }
                            .accessibilityIdentifier("pack_detail_share_with_people")
                        }

                        Divider()

                        Button("Edit Pack", systemImage: "pencil") {
                            showingEditSheet = true
                        }
                        .accessibilityIdentifier("pack_detail_edit_pack")
                        .keyboardShortcut("e", modifiers: .command)

                        Button("Delete Pack", systemImage: "trash", role: .destructive) {
                            showingDeletePackConfirmation = true
                        }
                        .accessibilityIdentifier("pack_detail_delete_pack")
                    } label: {
                        Label("More", systemImage: "ellipsis.circle")
                            .labelStyle(.iconOnly)
                    }
                    .accessibilityIdentifier("pack_detail_more_menu")
                    .accessibilityLabel("More")
                }
            }
        }
        .sheet(isPresented: $showingShareSheet) {
            SharePackSheet(pack: currentPack, viewModel: viewModel)
        }
        // The main window's list owns My Packs, so the copy goes there even when
        // this screen was opened with a view model of its own.
        .duplicatesPacks(request: $duplicateRequest, viewModel: appState?.packsVM ?? viewModel) { copy in
            openDuplicatedPack(copy)
        }
        .sheet(isPresented: $showingMembers) {
            PackMembersSheet(packId: currentPack.id, packName: currentPack.name) {
                viewModel.forgetSharedPack(pack.id)
                dismiss()
            }
        }
        .task(id: pack.id) { await refreshMembership() }
        .refreshable {
            if isMember { await refreshMembership() }
        }
        .alert(
            sharedAlert?.title ?? "",
            isPresented: Binding(get: { sharedAlert != nil }, set: { if !$0 { sharedAlert = nil } }),
            presenting: sharedAlert
        ) { _ in
            Button("OK", role: .cancel) {
                sharedAlert = nil
                if closesAfterAlert { dismiss() }
            }
        } message: { alert in
            Text(alert.message)
        }
        .sheet(isPresented: $showingEditSheet) {
            PackFormView(viewModel: viewModel, existingPack: currentPack)
        }
        .sheet(isPresented: $showingAddItemSheet) {
            PackItemFormView(packId: currentPack.id, viewModel: viewModel)
        }
        .sheet(item: $editingItem) { item in
            PackItemFormView(packId: currentPack.id, viewModel: viewModel, existingItem: item)
        }
        .sheet(item: $detailItem) { item in
            PackItemDetailView(
                item: item, packId: currentPack.id, viewModel: viewModel, isEditable: canEditItems
            )
        }
        .sheet(isPresented: $showingGapAnalysis) {
            GapAnalysisSheet(
                pack: currentPack,
                service: viewModel.service,
                packsViewModel: viewModel,
                onClose: { added in
                    if added > 0 {
                        statusMessage = addedStatusMessage(added: added, failed: 0, source: "gap analysis")
                    }
                }
            )
        }
        // See PacksListView: alert actions must be bare `Button`s — a modifier
        // on one wraps it in `ModifiedContent` and the alert degrades into a
        // clipped popover with buttons dropped.
        .alert(deletePackAlertTitle, isPresented: $showingDeletePackConfirmation) {
            Button("Delete", role: .destructive) { deletePack() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(deletePackAlertMessage)
        }
        .alert(deleteItemAlertTitle, isPresented: $showingDeleteConfirmation) {
            Button("Delete", role: .destructive) {
                if let item = itemPendingDeletion { deleteItem(item) }
            }
            Button("Cancel", role: .cancel) { itemPendingDeletion = nil }
        } message: {
            Text(deleteItemAlertMessage)
        }
        .sheet(isPresented: $showingAskAI) {
            PackAskAISheet(pack: currentPack)
        }
        .sheet(isPresented: $showingCatalogBrowser) {
            PackCatalogBrowserSheet(
                packId: currentPack.id,
                packsViewModel: viewModel,
                onAdded: { added, failed in
                    statusMessage = addedStatusMessage(
                        added: added, failed: failed, source: "the catalog"
                    )
                }
            )
        }
        .sheet(isPresented: $showingGearPicker) {
            PackGearPickerSheet(packId: currentPack.id) { added, failed in
                statusMessage = addedStatusMessage(added: added, failed: failed, source: "your gear")
            }
        }
        .sheet(isPresented: $showingItemsScan) {
            PackItemsScanSheet(
                packId: currentPack.id,
                packsViewModel: viewModel,
                onAdded: { added, failed in
                    statusMessage = addedStatusMessage(
                        added: added, failed: failed, source: "your photo"
                    )
                }
            )
        }
        .navigationDestination(isPresented: $showingWeightAnalysis) {
            PackWeightAnalysisView(pack: currentPack, viewModel: viewModel)
        }
        // ⌘I opens the manual add form directly. It can't live on the Add Item
        // toolbar Menu — the shortcut would merely open the menu — and a
        // `.hidden()` toolbar button still reserves its layout footprint. A
        // zero-size background button carries the shortcut without occupying
        // space in the bar.
        .background {
            Button("Add Item Manually") { showingAddItemSheet = true }
                .disabled(!canEditItems)
                .keyboardShortcut("i", modifiers: .command)
                .frame(width: 0, height: 0)
                .opacity(0)
                .accessibilityHidden(true)
        }
        // Only a public pack has a link, so a private one leaves the menu item off.
        .focusedSceneValue(\.sharePackAction, currentPack.isPublic == true && packShareURL != nil ? $triggerShare : nil)
        .onChange(of: triggerShare) { _, new in
            guard new else { return }
            triggerShare = false
            // Your own pack opens the sheet that decides who can see it; someone
            // else's pack is public, so its link is copied straight away.
            if isOwnPack {
                showingShareSheet = true
            } else if let url = packShareURL {
                #if os(macOS)
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(url.absoluteString, forType: .string)
                #endif
            }
        }
        .safeAreaInset(edge: .bottom) {
            // Reset and Mark All Packed both act on items, so on an empty pack
            // they are two more controls that explain nothing — the same problem
            // as the disabled Start Packing row in #2696. The empty state is the
            // whole screen instead.
            if isPackingMode && !items.isEmpty {
                packingToolbar
            }
        }
        .overlay(alignment: .bottom) {
            if let statusMessage {
                Text(statusMessage)
                    .font(.callout.weight(.medium))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .shadow(radius: 8, y: 2)
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .accessibilityIdentifier("pack_detail_status_toast")
                    .task(id: statusMessage) {
                        let shown = statusMessage
                        // `try?` would swallow the cancellation a replacing toast
                        // causes, and the old task would then clear the new
                        // message early. Bail on cancellation, and only clear
                        // what this task actually put up.
                        do {
                            try await Task.sleep(for: .seconds(2.5))
                        } catch {
                            return
                        }
                        if self.statusMessage == shown {
                            withAnimation { self.statusMessage = nil }
                        }
                    }
            }
        }
        .animation(.spring(duration: 0.3), value: statusMessage)
        .animation(.easeInOut(duration: 0.2), value: isPackingMode)
    }

    /// Toast copy for a bulk add. A partial failure has to say so — reporting
    /// only the successes leaves the user believing everything landed.
    ///
    /// Pluralized in Swift rather than with `^[…](inflect: true)` markup: that
    /// markup is only resolved for strings that go through a localization
    /// catalog, and this target ships no `.xcstrings`, so it rendered verbatim.
    private func addedStatusMessage(added: Int, failed: Int, source: String) -> String {
        if failed > 0 {
            return "Added \(Self.itemCountPhrase(added)), \(Self.itemCountPhrase(failed)) couldn't be added"
        }
        return "Added \(Self.itemCountPhrase(added)) from \(source)"
    }

    private static func itemCountPhrase(_ count: Int) -> String {
        "\(count) \(count == 1 ? "item" : "items")"
    }

    // MARK: - Shared packs

    /// Member photos under the title; opens the members sheet.
    private func membersRow(_ membership: PackMembers) -> some View {
        Button {
            showingMembers = true
        } label: {
            HStack(spacing: 10) {
                AvatarStack(people: membership.everyone, max: 5)
                if sharedRole == .viewer {
                    Text("View Only")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(.quaternary, in: Capsule())
                        .accessibilityIdentifier("pack_detail_view_only")
                }
                Spacer(minLength: 0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(sharedRole == .viewer
            ? "People in this pack, view only"
            : "People in this pack")
        .accessibilityHint("Opens sharing")
        .accessibilityIdentifier("pack_detail_members_row")
    }

    /// The toolbar in a pack someone shares with the user.
    @ToolbarContentBuilder
    private var memberToolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .primaryAction) {
            if canEditItems {
                Menu {
                    addItemOptions
                } label: {
                    Label("Add Item", systemImage: "plus")
                        .labelStyle(.iconOnly)
                }
                .accessibilityIdentifier("pack_detail_add_item_button")
                .accessibilityLabel("Add Item")
            }

            Menu {
                Button("Start Packing", systemImage: "checklist") {
                    startPackingMode()
                }
                .accessibilityIdentifier("pack_detail_start_packing")

                Divider()

                Button("Weight Analysis", systemImage: "chart.bar.fill") {
                    showingWeightAnalysis = true
                }
                .disabled(items.isEmpty)

                Button("Share with People", systemImage: "person.2") {
                    showingMembers = true
                }
                .accessibilityIdentifier("pack_detail_share_with_people")

                Button(isCopying ? "Copying…" : "Copy to My Packs", systemImage: "doc.on.doc") {
                    copyToMyPacks()
                }
                .disabled(isCopying)
                .accessibilityIdentifier("pack_detail_copy_to_my_packs")
            } label: {
                Label("More", systemImage: "ellipsis.circle")
                    .labelStyle(.iconOnly)
            }
            .accessibilityIdentifier("pack_detail_more_menu")
            .accessibilityLabel("More")
        }
    }

    /// Loads who is in the pack and, for a pack shared with the user, its
    /// latest items, so other members' changes show when it opens.
    private func refreshMembership() async {
        guard SharedPacksStore.isAvailable else { return }
        do {
            let members = try await sharedStore.loadMembers(of: pack.id)
            guard members.myRole != .owner || members.isShared else { return }
            if members.myRole != .owner, !isOwnPack {
                try await viewModel.loadSharedPack(pack.id)
            }
            sharedStore.markViewed(pack.id)
        } catch {
            // Someone else's public pack has no members to load; only a pack
            // the user was in can be lost.
            guard isMember, SharedPacksView.isGone(error) else { return }
            viewModel.forgetSharedPack(pack.id)
            sharedStore.forget(pack.id)
            closesAfterAlert = true
            sharedAlert = FeedAlert(
                title: "Pack Unavailable",
                message: "This pack was deleted or is no longer shared with you."
            )
        }
    }

    private func copyToMyPacks() {
        isCopying = true
        UserAction.start {
            defer { isCopying = false }
            do {
                let copy = try await viewModel.copyPack(currentPack, context: modelContext)
                statusMessage = "\u{201C}\(copy.name)\u{201D} is now in your packs."
            } catch {
                sharedAlert = .failure("Couldn't Copy the Pack", error)
            }
        }
    }

    // MARK: - Packing mode

    private func startPackingMode() {
        packingFilter = .all
        isPackingMode = true
    }

    private func exitPackingMode() {
        isPackingMode = false
        packingFilter = .all
    }

    /// Shown at the top of the list while packing: how far along you are.
    /// Leaves someone else's pack for the copy in My Packs. A standalone Mac
    /// pack window has no list to switch to, so the copy opens in its own window.
    private func openDuplicatedPack(_ copy: Pack) {
        guard let appState else {
            #if os(macOS)
            openWindow(id: "pack", value: copy.id)
            #endif
            return
        }
        appState.navItem = .packs
        appState.duplicatedPackId = copy.id
        dismiss()
    }

    private var packingHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(packedCount) of \(items.count) packed")
                    .font(.headline.monospacedDigit())
                Spacer()
                Text("\(Int(packingProgress * 100))%")
                    .font(.subheadline.monospacedDigit().bold())
                    .foregroundStyle(progressTint)
            }

            ProgressView(value: packingProgress)
                .tint(progressTint)

            Picker("Filter", selection: $packingFilter) {
                ForEach(PackingFilter.allCases) { filter in
                    Text(filter.label).tag(filter)
                }
            }
            .pickerStyle(.segmented)
            // Same reason as the Packs list pickers: the macOS leading title
            // label compresses before the control does in a narrow column.
            .labelsHidden()
            .accessibilityIdentifier("pack_packing_filter")
        }
        .padding(14)
        .background(progressTint.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
        .accessibilityIdentifier("pack_packing_header")
    }

    /// Shown outside packing mode when a pass is already underway, so progress
    /// isn't invisible until you re-enter the mode.
    private var packingResumeSummary: some View {
        Button { startPackingMode() } label: {
            HStack(spacing: 12) {
                Image(systemName: packedCount == items.count ? "checkmark.circle.fill" : "checklist")
                    .font(.title3)
                    .foregroundStyle(progressTint)
                VStack(alignment: .leading, spacing: 3) {
                    Text(packedCount == items.count ? "Pack is fully packed" : "Packing in progress")
                        .font(.subheadline.weight(.medium))
                    Text("\(packedCount) of \(items.count) items checked off")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }
            .padding(12)
            .background(progressTint.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pack_packing_resume")
    }

    private var packingToolbar: some View {
        HStack {
            Button("Reset", systemImage: "arrow.counterclockwise") {
                packingStore.reset(packId: currentPack.id)
            }
            .disabled(packedCount == 0)
            .accessibilityIdentifier("pack_packing_reset")

            Spacer()

            Button("Mark All Packed", systemImage: "checkmark.circle") {
                for item in items {
                    packingStore.setPacked(true, itemId: item.id, in: currentPack.id)
                }
            }
            .disabled(packedCount == items.count)
            .accessibilityIdentifier("pack_packing_mark_all")
        }
        .font(.callout)
        .labelStyle(.titleAndIcon)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private var deletePackAlertTitle: String {
        "Delete \(currentPack.name)?"
    }

    /// Same wording as the Packs list, so deleting from either place reads the same.
    private var deletePackAlertMessage: String {
        let count = items.count
        return "\"\(currentPack.name)\" and its \(count) item\(count == 1 ? "" : "s") will be deleted. This cannot be undone."
    }

    /// Deletes the pack and leaves the screen — staying would render a pack that no
    /// longer exists. Like the list's delete, an unreachable server queues the delete
    /// for replay rather than failing at the call site.
    private func deletePack() {
        let packId = currentPack.id
        UserAction.start {
            await viewModel.deletePack(packId, context: modelContext)
            dismiss()
        }
    }

    private var deleteItemAlertTitle: String {
        "Delete \(itemPendingDeletion?.name ?? "Item")?"
    }

    private var deleteItemAlertMessage: String {
        guard let item = itemPendingDeletion else { return "" }
        return "\"\(item.name)\" will be removed from this pack. This cannot be undone."
    }

    /// Captures the row that requested deletion, then presents the alert.
    private func requestDelete(_ item: PackItem) {
        itemPendingDeletion = item
        showingDeleteConfirmation = true
    }

    private func deleteItem(_ item: PackItem) {
        itemPendingDeletion = nil
        UserAction.start {
            do {
                try await viewModel.deleteItem(item.id, from: currentPack.id, context: modelContext)
                error = nil
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private func categoryHeader(_ category: String, groups: OrderedDictionary<String, [PackItem]>) -> some View {
        let isTarget = dropTargetCategory == category
        return HStack {
            Text(category.capitalized)
                .font(.caption.uppercaseSmallCaps())
                .foregroundStyle(.secondary)
            Spacer()
            Text("\(groups[category]?.count ?? 0) items")
                .font(.caption2)
                .foregroundStyle(.tertiary)
        }
        .padding(.horizontal)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(isTarget ? Color.accentColor.opacity(0.12) : Color.clear)
        .overlay(alignment: .bottom) {
            if isTarget {
                Rectangle().fill(Color.accentColor).frame(height: 2)
            }
        }
        // Drop target: dragged item IDs get re-categorized here. Disabled while
        // packing — rows aren't draggable in that mode, and a stray drop
        // shouldn't recategorize gear mid-checklist.
        .dropDestination(for: String.self) { itemIds, _ in
            guard !isPackingMode, canEditItems,
                  let itemId = itemIds.first,
                  let item = items.first(where: { $0.id == itemId }),
                  item.category != category else { return false }
            UserAction.start {
                do {
                    try await viewModel.updateItem(
                        itemId, in: currentPack.id,
                        name: item.name,
                        weight: item.weight,
                        weightUnit: item.weightUnit.rawValue,
                        quantity: item.effectiveQuantity,
                        category: category == "Uncategorized" ? nil : category,
                        consumable: item.consumable,
                        worn: item.worn,
                        notes: item.notes,
                        context: modelContext
                    )
                } catch {
                    self.error = error.localizedDescription
                }
            }
            return true
        } isTargeted: { targeted in
            dropTargetCategory = targeted ? category : nil
        }
    }

    /// The way into Weight Analysis, as its own row so it reads as a link
    /// rather than leaving the summary cards to look tappable.
    private var weightAnalysisLink: some View {
        Button { showingWeightAnalysis = true } label: {
            HStack(spacing: 12) {
                Image(systemName: "chart.bar.fill")
                    .foregroundStyle(.tint)
                Text("Weight Analysis")
                    .fontWeight(.medium)
                    .foregroundStyle(.primary)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pack_detail_weight_analysis_link")
    }

    private var weightSummary: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            // `currentPack`, not the captured `pack`: the latter is a stale snapshot
            // from when the view was pushed, so totals kept showing weights for items
            // the live pack no longer has (empty list next to a non-zero total).
            weightCard("Total", value: currentPack.totalWeight, color: .blue)
            weightCard("Base", value: currentPack.baseWeight, color: .green)
            weightCard("Worn", value: currentPack.derivedWornWeight, color: .orange)
            weightCard("Consumable", value: currentPack.derivedConsumableWeight, color: .purple)
        }
    }

    private func weightCard(_ label: String, value: Double?, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(currentPack.formattedWeight(value, in: weightUnit))
                .font(.callout.monospacedDigit().bold())
                .foregroundStyle(color)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
    }
}
