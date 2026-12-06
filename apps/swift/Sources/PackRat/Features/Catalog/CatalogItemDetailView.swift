import SwiftData
import SwiftUI

/// The page for one catalog product. See docs/features/catalog-item-detail.md.
///
/// Photos, name and rating, key facts, the user's own relationship to it,
/// where to buy it, description, specifications, variants, reviews and
/// questions, how many packs carry it, and similar gear. Sections with nothing
/// to show do not appear.
struct CatalogItemDetailView: View {
    let item: CatalogItem
    let packsViewModel: PacksViewModel
    /// Pushed onto the catalog's stack rather than presented as a sheet, so it
    /// brings no stack or Done button of its own.
    var isPushed = false

    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(\.undoManager) private var undoManager
    @Environment(\.weightUnit) private var weightUnit
    @Environment(\.openURL) private var openURL

    @State private var details: CatalogItemDetails?
    @State private var similar: [CatalogItem] = []
    @State private var showingAddToPack = false
    @State private var gearDraft: GearItem?
    @State private var showingOwnedGear = false
    @State private var shownPackId: String?
    @State private var showingListedItem = false
    @State private var gearPackTarget: GearItem?
    @State private var viewerIndex: Int?
    @State private var selectedImageIndex = 0

    private var product: CatalogItem { details?.item ?? item }
    private var gearEnabled: Bool { FeatureFlagStore.shared.isEnabled("enableGearInventory") }
    private var shoppingEnabled: Bool { FeatureFlagStore.shared.isEnabled("enableShoppingList") }

    private var ownedGear: GearItem? {
        gearEnabled ? appState.gearVM.owned(catalogItemId: item.id, name: item.name) : nil
    }

    private var listedItem: ShoppingListItem? {
        shoppingEnabled ? appState.shoppingVM.existing(catalogItemId: item.id) : nil
    }

    private var packsCarrying: [Pack] {
        packsViewModel.packs.activePacks.filter { pack in
            pack.activeItems.contains { $0.catalogItemId == item.id }
        }
    }

    private var shareURL: URL? {
        product.productUrl.isEmpty ? nil : URL(string: product.productUrl)
    }

    var body: some View {
        if isPushed {
            content
        } else {
            NavigationStack {
                content
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Done") { dismiss() }
                        }
                    }
            }
            #if os(macOS)
            .frame(minWidth: 520, minHeight: 600)
            #endif
        }
    }

    // MARK: Layout

    private var content: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                gallery
                titleBlock
                keyFacts
                yoursRow
                whereToBuy
                descriptionSection
                specsSection
                variantsSection
                reviewsSection
                questionsSection
                usageSection
                similarSection
            }
            .padding(.bottom, 24)
            .readableWidth()
        }
        .navigationTitle(product.displayName)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) { bottomBar }
        #endif
        .toolbar { toolbarContent }
        .task(id: item.id) { await load() }
        .sheet(isPresented: $showingAddToPack) {
            AddCatalogItemToPackSheet(item: product) { result in
                appState.catalogBanner = CatalogAddToPack.banner(
                    for: result, appState: appState, context: modelContext, undoManager: undoManager,
                    onViewPack: { shownPackId = $0 }
                )
            }
        }
        .sheet(item: $gearDraft) { draft in
            GearItemFormView(mode: .add(draft), viewModel: appState.gearVM) { saved in
                appState.catalogBanner = ActionBanner(
                    message: "Added \(saved.name) to your gear.", systemImage: "shippingbox.fill"
                )
            }
        }
        .sheet(item: $gearPackTarget) { gear in
            GearPackPickerSheet(gear: [gear]) { result, pack in
                appState.catalogBanner = ActionBanner(
                    message: GearPacking.message(for: result, packName: pack.name),
                    systemImage: "backpack.fill"
                )
            }
        }
        .navigationDestination(isPresented: $showingOwnedGear) {
            if let owned = ownedGear {
                GearItemDetailView(
                    gearId: owned.id,
                    viewModel: appState.gearVM,
                    packsViewModel: packsViewModel,
                    onAddToPack: { gearPackTarget = $0 },
                    onDelete: { gear in
                        UserAction.start {
                            let removed = await appState.gearVM.delete(ids: [gear.id], context: modelContext)
                            appState.catalogBanner = .undo("Deleted \(gear.name).") {
                                UserAction.start { await appState.gearVM.restore(removed, context: modelContext) }
                            }
                        }
                    }
                )
            }
        }
        .navigationDestination(isPresented: $showingListedItem) {
            if let listed = listedItem {
                ShoppingItemDetailView(
                    itemId: listed.id,
                    onTogglePurchased: { togglePurchased($0) },
                    onDelete: { entry in
                        UserAction.start {
                            let removed = await appState.shoppingVM.delete(ids: [entry.id], context: modelContext)
                            appState.catalogBanner = .undo("Deleted \(entry.name).") {
                                UserAction.start { await appState.shoppingVM.restore(removed, context: modelContext) }
                            }
                        }
                    }
                )
            }
        }
        .actionBanner(Binding(get: { appState.catalogBanner }, set: { appState.catalogBanner = $0 }))
        .packDestination($shownPackId, packs: packsViewModel)
        #if os(iOS)
        .fullScreenCover(item: Binding(
            get: { viewerIndex.map(CatalogPhotoViewerItem.init) },
            set: { viewerIndex = $0?.index }
        )) { start in
            CatalogPhotoViewer(images: product.images ?? [], startIndex: start.index)
        }
        #else
        .sheet(item: Binding(
            get: { viewerIndex.map(CatalogPhotoViewerItem.init) },
            set: { viewerIndex = $0?.index }
        )) { start in
            CatalogPhotoViewer(images: product.images ?? [], startIndex: start.index)
                .frame(minWidth: 640, minHeight: 560)
        }
        #endif
    }

    // MARK: Actions

    @ToolbarContentBuilder
    private var toolbarContent: some ToolbarContent {
        #if os(iOS)
        ToolbarItemGroup(placement: .topBarTrailing) {
            if shoppingEnabled { shoppingButton(compact: true) }
            if let shareURL {
                ShareLink(item: shareURL, subject: Text(product.displayName)) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
        }
        #else
        ToolbarItemGroup(placement: .primaryAction) {
            Button { showingAddToPack = true } label: {
                Label("Add to Pack", systemImage: "backpack")
            }
            .keyboardShortcut("p", modifiers: [.command, .shift])
            .help("Add to a pack (⇧⌘P)")
            .accessibilityIdentifier("catalog_detail_add_to_pack_button")
            if gearEnabled { gearButton(compact: true) }
            if shoppingEnabled { shoppingButton(compact: true) }
            if let shareURL {
                ShareLink(item: shareURL, subject: Text(product.displayName)) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
        }
        #endif
    }

    #if os(iOS)
    private var bottomBar: some View {
        HStack(spacing: 12) {
            if gearEnabled {
                gearButton(compact: false)
                    .buttonStyle(.bordered)
                    .controlSize(.large)
            }
            Button { showingAddToPack = true } label: {
                Label("Add to Pack", systemImage: "plus")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .accessibilityIdentifier("catalog_detail_add_to_pack_button")
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .background(.bar)
    }
    #endif

    /// iPhone pushes the gear's detail; the Mac switches to Gear Inventory
    /// with the gear selected, where its inspector already shows it.
    private func openOwnedGear() {
        #if os(macOS)
        guard let owned = ownedGear else { return }
        appState.selectedGearId = owned.id
        appState.navItem = .gearInventory
        #else
        showingOwnedGear = true
        #endif
    }

    @ViewBuilder
    private func gearButton(compact: Bool) -> some View {
        if ownedGear != nil {
            Button { openOwnedGear() } label: {
                Label(compact ? "In Gear Inventory" : "In Inventory", systemImage: "checkmark.seal.fill")
                    .lineLimit(1)
            }
            .keyboardShortcut("g", modifiers: [.command, .shift])
            .help("Open it in Gear Inventory")
            .accessibilityIdentifier("catalog_detail_in_your_gear")
        } else {
            Button { gearDraft = GearItem.from(catalog: product) } label: {
                Label(compact ? "Add to Gear Inventory" : "Add to Inventory", systemImage: "shippingbox")
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
            }
            .keyboardShortcut("g", modifiers: [.command, .shift])
            .help("Add to Gear Inventory (⇧⌘G)")
            .accessibilityIdentifier("catalog_detail_add_to_gear")
        }
    }

    @ViewBuilder
    private func shoppingButton(compact: Bool) -> some View {
        if listedItem != nil {
            Button { showingListedItem = true } label: {
                Label("On Shopping List", systemImage: "cart.fill")
            }
            .keyboardShortcut("l", modifiers: [.command, .shift])
            .help("Open it on your Shopping List")
            .accessibilityIdentifier("catalog_detail_on_shopping_list")
        } else {
            Button { addToShoppingList() } label: {
                Label("Add to Shopping List", systemImage: "cart.badge.plus")
            }
            .keyboardShortcut("l", modifiers: [.command, .shift])
            .help("Add to Shopping List (⇧⌘L)")
            .accessibilityIdentifier("catalog_detail_add_to_shopping_list")
        }
    }

    private func addToShoppingList() {
        UserAction.start {
            let added = await appState.shoppingVM.add(ShoppingListItem.from(catalog: product), context: modelContext)
            let undo: @MainActor () -> Void = {
                UserAction.start { await appState.shoppingVM.delete(ids: [added.id], context: modelContext) }
            }
            undoManager?.registerAction("Add to Shopping List", undo: undo)
            appState.catalogBanner = ActionBanner(
                message: "Added to your Shopping List.",
                systemImage: "cart.fill",
                actions: [.init(title: "Undo", perform: undo)]
            )
        }
    }

    private func togglePurchased(_ entry: ShoppingListItem) {
        UserAction.start {
            if entry.isPurchased {
                await appState.shoppingVM.unpurchase(entry, gear: appState.gearVM, context: modelContext)
            } else {
                await appState.shoppingVM.purchase(entry, gear: appState.gearVM, context: modelContext)
                appState.catalogBanner = ActionBanner(
                    message: "Added \(entry.name) to Gear Inventory.", systemImage: "shippingbox.fill"
                )
            }
        }
    }

    private func load() async {
        if gearEnabled, !appState.gearVM.hasLoaded { await appState.gearVM.load(context: modelContext) }
        if shoppingEnabled, !appState.shoppingVM.hasLoaded { await appState.shoppingVM.load(context: modelContext) }
        async let fetchedDetails = try? CatalogService.shared.details(id: item.id)
        async let fetchedSimilar = try? CatalogService.shared.similar(id: item.id, limit: 10)
        details = await fetchedDetails
        similar = await fetchedSimilar ?? []
    }

    // MARK: Sections

    @ViewBuilder
    private var gallery: some View {
        let images = product.images ?? []
        if images.isEmpty {
            CatalogArtwork(item: product, iconSize: 48)
                .frame(height: 260)
                .clipShape(Rectangle())
        } else {
            #if os(iOS)
            TabView(selection: $selectedImageIndex) {
                ForEach(Array(images.enumerated()), id: \.offset) { index, url in
                    Button { viewerIndex = index } label: {
                        RemoteImage(url: url, contentMode: .fit) {
                            CatalogArtwork(item: product, iconSize: 48)
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 280)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Photo \(index + 1) of \(images.count)")
                    .accessibilityHint("Opens the photo full screen.")
                    .tag(index)
                }
            }
            .frame(height: 280)
            .tabViewStyle(.page(indexDisplayMode: images.count > 1 ? .always : .never))
            .indexViewStyle(.page(backgroundDisplayMode: .always))
            #else
            // A Mac TabView has no page style and draws a tab strip, so the
            // photos step with arrow buttons instead.
            let index = min(selectedImageIndex, images.count - 1)
            RemoteImage(url: images[index], contentMode: .fit) {
                CatalogArtwork(item: product, iconSize: 48)
            }
            .id(index)
            .frame(maxWidth: .infinity)
            .frame(height: 260)
            .overlay {
                if images.count > 1 {
                    HStack {
                        imageStepButton("chevron.left", label: "Previous Photo", offset: -1, count: images.count)
                        Spacer()
                        imageStepButton("chevron.right", label: "Next Photo", offset: 1, count: images.count)
                    }
                    .padding(.horizontal, 12)
                }
            }
            .overlay(alignment: .bottom) {
                if images.count > 1 {
                    PageDots(count: images.count, selection: index)
                        .padding(.bottom, 8)
                }
            }
            #endif
        }
    }

    #if os(macOS)
    private func imageStepButton(_ symbol: String, label: String, offset: Int, count: Int) -> some View {
        Button {
            selectedImageIndex = (selectedImageIndex + offset + count) % count
        } label: {
            Image(systemName: symbol)
                .font(.title3.weight(.semibold))
                .frame(width: 32, height: 32)
                .background(.regularMaterial, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
    #endif

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(product.displayName)
                .font(.title2.bold())
                .fixedSize(horizontal: false, vertical: true)
            let byline = [product.displayBrand, product.model?.trimmedNonEmpty].compactMap { $0 }
            if !byline.isEmpty {
                Text(byline.joined(separator: " · "))
                    .font(.callout)
                    .foregroundStyle(.tint)
            }
            if let rating = product.ratingValue, rating > 0 {
                HStack(spacing: 4) {
                    StarRating(value: rating)
                    Text(String(format: "%.1f", rating)).font(.callout.monospacedDigit())
                    if let count = product.reviewCount, count > 0 {
                        Text("(\(count) \(count == 1 ? "review" : "reviews"))")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.horizontal)
    }

    private var keyFacts: some View {
        let facts: [(String, String, String)] = [
            product.displayWeight(in: weightUnit).trimmedNonEmpty.map { ("Weight", $0, "scalemass") },
            (details?.displayPrice ?? product.displayPrice).map { ("Price", $0, "tag") },
            product.categories?.first.map { ("Category", $0.catalogCategoryDisplayName, "square.grid.2x2") },
            availabilityText.map { ("Availability", $0, product.isInStock ? "checkmark.circle" : "xmark.circle") },
        ].compactMap { $0 }
        return LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 10)], spacing: 10) {
            ForEach(facts, id: \.0) { title, value, symbol in
                VStack(alignment: .leading, spacing: 4) {
                    Label(title, systemImage: symbol)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Text(value)
                        .font(.headline)
                        .foregroundStyle(title == "Availability" && !product.isInStock ? .red : .primary)
                        .lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.horizontal)
    }

    private var availabilityText: String? {
        switch product.availability {
        case "in_stock": "In stock"
        case "out_of_stock": "Out of stock"
        case "preorder": "Preorder"
        default: nil
        }
    }

    @ViewBuilder
    private var yoursRow: some View {
        let packs = packsCarrying
        if ownedGear != nil || !packs.isEmpty || listedItem != nil {
            VStack(alignment: .leading, spacing: 8) {
                sectionTitle("Yours")
                HStack(spacing: 8) {
                    if ownedGear != nil {
                        Button { openOwnedGear() } label: {
                            YoursChip(title: "In your gear", systemImage: "checkmark.seal.fill")
                        }
                        .buttonStyle(.plain)
                    }
                    if packs.count == 1, let pack = packs.first {
                        NavigationLink {
                            PackDetailView(pack: pack, viewModel: packsViewModel)
                        } label: {
                            YoursChip(title: "In \(pack.name)", systemImage: "backpack.fill")
                        }
                        .buttonStyle(.plain)
                    } else if packs.count > 1 {
                        Menu {
                            ForEach(packs) { pack in
                                Button(pack.name) { shownPackId = pack.id }
                            }
                        } label: {
                            YoursChip(title: "In \(packs.count) packs", systemImage: "backpack.fill")
                        }
                        .menuStyle(.button)
                        .buttonStyle(.plain)
                    }
                    if listedItem != nil {
                        Button { showingListedItem = true } label: {
                            YoursChip(title: "On your Shopping List", systemImage: "cart.fill")
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var whereToBuy: some View {
        let productURL = URL(string: product.productUrl).flatMap { product.productUrl.isEmpty ? nil : $0 }
        let links = (details?.links ?? []).filter { URL(string: $0.url) != nil && $0.url != product.productUrl }
        if productURL != nil || !links.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                sectionTitle("Where to Buy")
                VStack(spacing: 0) {
                    if let productURL {
                        Button { openURL(productURL) } label: {
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(product.seller?.trimmedNonEmpty ?? productURL.host() ?? "Retailer")
                                        .font(.body.weight(.medium))
                                        .lineLimit(2)
                                    if let availability = availabilityText {
                                        Text(availability)
                                            .font(.caption)
                                            .foregroundStyle(product.isInStock ? Color.secondary : Color.red)
                                    }
                                }
                                Spacer()
                                if let price = details?.displayPrice ?? product.displayPrice {
                                    Text(price).font(.headline).monospacedDigit()
                                        .lineLimit(1)
                                        .fixedSize()
                                        .layoutPriority(1)
                                }
                                // A labelled button rather than a bare arrow, which
                                // next to a price reads as "price going up".
                                HStack(spacing: 4) {
                                    Text("Visit Site")
                                    Image(systemName: "arrow.up.right.square")
                                }
                                .font(.subheadline.weight(.semibold))
                                .lineLimit(1)
                                .fixedSize()
                                .layoutPriority(1)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(.tint.opacity(0.12), in: Capsule())
                                .foregroundStyle(.tint)
                            }
                            .padding(14)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("catalog_detail_retailer")
                    }
                    ForEach(links, id: \.url) { link in
                        if let url = URL(string: link.url) {
                            Divider().padding(.leading, 14)
                            Link(destination: url) {
                                HStack {
                                    Text(link.title.trimmedNonEmpty ?? url.host() ?? "Link")
                                    Spacer()
                                    Image(systemName: "safari").foregroundStyle(.tint)
                                }
                                .padding(14)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var descriptionSection: some View {
        if let text = product.description?.trimmedNonEmpty {
            VStack(alignment: .leading, spacing: 8) {
                sectionTitle("Description")
                ExpandableText(text: text)
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var specsSection: some View {
        let extra: [CatalogSpec] = [
            details?.material?.trimmedNonEmpty.map { CatalogSpec(name: "Material", value: $0) },
            product.color?.trimmedNonEmpty.map { CatalogSpec(name: "Color", value: $0) },
            product.size?.trimmedNonEmpty.map { CatalogSpec(name: "Size", value: $0) },
            details?.condition?.trimmedNonEmpty.map { CatalogSpec(name: "Condition", value: $0) },
        ].compactMap { $0 }
        let known = Set((details?.specs ?? []).map { $0.name.lowercased() })
        let specs = (details?.specs ?? []) + extra.filter { !known.contains($0.name.lowercased()) }
        if !specs.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                sectionTitle("Specifications")
                VStack(spacing: 0) {
                    ForEach(Array(specs.enumerated()), id: \.offset) { index, spec in
                        if index > 0 { Divider().padding(.leading, 14) }
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text(spec.name)
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Text(spec.value)
                                .fontWeight(.medium)
                                .multilineTextAlignment(.trailing)
                                .frame(maxWidth: .infinity, alignment: .trailing)
                        }
                        .font(.subheadline)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .accessibilityElement(children: .combine)
                    }
                }
                .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var variantsSection: some View {
        if let variants = details?.variants, !variants.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                sectionTitle("Variants")
                ForEach(variants, id: \.attribute) { variant in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(variant.attribute.capitalized).font(.subheadline.weight(.medium))
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(variant.values, id: \.self) { value in
                                    Text(value)
                                        .font(.caption)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 5)
                                        .background(.secondary.opacity(0.12), in: Capsule())
                                }
                            }
                        }
                    }
                }
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var reviewsSection: some View {
        if let reviews = details?.reviews, !reviews.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    sectionTitle("Reviews")
                    Spacer()
                    if reviews.count > 3 {
                        NavigationLink("See All \(reviews.count)") {
                            CatalogReviewsList(reviews: reviews)
                        }
                        .font(.subheadline)
                    }
                }
                ForEach(Array(reviews.prefix(3).enumerated()), id: \.offset) { _, review in
                    ReviewCard(review: review)
                }
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var questionsSection: some View {
        // FAQs read the same as answered questions on the page.
        let questions = (details?.questions ?? []) + (details?.faqs ?? []).map {
            CatalogQuestion(question: $0.question, answers: [CatalogAnswer(a: $0.answer, date: nil, user: nil)])
        }
        if !questions.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    sectionTitle("Questions & Answers")
                    Spacer()
                    if questions.count > 2 {
                        NavigationLink("See All \(questions.count)") {
                            CatalogQuestionsList(questions: questions)
                        }
                        .font(.subheadline)
                    }
                }
                ForEach(Array(questions.prefix(2).enumerated()), id: \.offset) { _, question in
                    QuestionCard(question: question)
                }
            }
            .padding(.horizontal)
        }
    }

    @ViewBuilder
    private var usageSection: some View {
        if let count = details?.usageCount, count > 0 {
            Label(
                count == 1 ? "Used in 1 pack on PackRat" : "Used in \(count) packs on PackRat",
                systemImage: "person.2.fill"
            )
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .padding(.horizontal)
            .accessibilityIdentifier("catalog_detail_usage")
        }
    }

    @ViewBuilder
    private var similarSection: some View {
        if !similar.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                sectionTitle("Similar Gear").padding(.horizontal)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 12) {
                        ForEach(similar) { other in
                            NavigationLink {
                                CatalogItemDetailView(item: other, packsViewModel: packsViewModel, isPushed: true)
                            } label: {
                                SimilarGearCard(item: other)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal)
                }
            }
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title).font(.title3.weight(.semibold))
    }
}

// MARK: - Pieces

private struct CatalogPhotoViewerItem: Identifiable {
    let index: Int
    var id: Int { index }
}

/// Full-screen photos with pinch to zoom.
private struct CatalogPhotoViewer: View {
    let images: [String]
    let startIndex: Int
    @Environment(\.dismiss) private var dismiss
    @State private var index = 0

    var body: some View {
        NavigationStack {
            TabView(selection: $index) {
                ForEach(Array(images.enumerated()), id: \.offset) { offset, url in
                    ZoomableImage(url: url).tag(offset)
                }
            }
            #if os(iOS)
            .tabViewStyle(.page(indexDisplayMode: images.count > 1 ? .always : .never))
            .background(Color.black.ignoresSafeArea())
            .toolbarBackground(.hidden, for: .navigationBar)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                }
            }
        }
        .onAppear { index = startIndex }
    }
}

private struct ZoomableImage: View {
    let url: String
    @State private var scale: CGFloat = 1
    @State private var lastScale: CGFloat = 1

    var body: some View {
        RemoteImage(url: url, contentMode: .fit) { Color.clear }
            .scaleEffect(scale)
            .gesture(
                MagnifyGesture()
                    .onChanged { value in scale = min(5, max(1, lastScale * value.magnification)) }
                    .onEnded { _ in lastScale = scale }
            )
            .onTapGesture(count: 2) {
                withAnimation(.snappy) {
                    scale = scale > 1 ? 1 : 2.5
                    lastScale = scale
                }
            }
            .accessibilityAddTraits(.isImage)
    }
}

private struct StarRating: View {
    let value: Double

    var body: some View {
        HStack(spacing: 1) {
            ForEach(0..<5) { index in
                let fill = value - Double(index)
                Image(systemName: fill >= 0.75 ? "star.fill" : (fill >= 0.25 ? "star.leadinghalf.filled" : "star"))
                    .font(.caption)
                    .foregroundStyle(.yellow)
            }
        }
        .accessibilityHidden(true)
    }
}

private struct YoursChip: View {
    let title: String
    let systemImage: String

    var body: some View {
        Label(title, systemImage: systemImage)
            .font(.subheadline.weight(.medium))
            .lineLimit(1)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(Color.accentColor.opacity(0.12), in: Capsule())
            .foregroundStyle(Color.accentColor)
    }
}

private struct ExpandableText: View {
    let text: String
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            // Selectable text ignores lineLimit on the Mac and draws past its
            // frame, so only the expanded text is selectable.
            if expanded {
                Text(text)
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            } else {
                Text(text)
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .lineLimit(5)
            }
            if text.count > 280 {
                Button(expanded ? "Show Less" : "Show More") {
                    withAnimation(.snappy) { expanded.toggle() }
                }
                .font(.subheadline)
            }
        }
    }
}

private struct ReviewCard: View {
    let review: CatalogReview

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                StarRating(value: review.rating)
                if review.verified == true {
                    Label("Verified", systemImage: "checkmark.seal")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if let date = review.date?.trimmedNonEmpty {
                    Text(date.toDate()?.formatted(date: .abbreviated, time: .omitted) ?? date)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            if let title = review.title?.trimmedNonEmpty {
                Text(title).font(.subheadline.weight(.semibold))
            }
            if let text = review.text?.trimmedNonEmpty {
                Text(text).font(.subheadline).foregroundStyle(.secondary).lineLimit(6)
            }
            if let name = review.userName?.trimmedNonEmpty {
                Text(name).font(.caption).foregroundStyle(.tertiary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Rated \(Int(review.rating.rounded())) out of 5. \(review.title ?? "") \(review.text ?? "")")
    }
}

private struct QuestionCard: View {
    let question: CatalogQuestion

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(question.question).font(.subheadline.weight(.semibold))
            if let answer = question.answers.first {
                Text(answer.a).font(.subheadline).foregroundStyle(.secondary).lineLimit(5)
                if question.answers.count > 1 {
                    Text(question.answers.count == 2 ? "1 more answer" : "\(question.answers.count - 1) more answers")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
            } else {
                Text("No answers yet.").font(.subheadline).foregroundStyle(.tertiary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

private struct CatalogReviewsList: View {
    let reviews: [CatalogReview]

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                ForEach(Array(reviews.enumerated()), id: \.offset) { _, review in
                    ReviewCard(review: review)
                }
            }
            .padding()
            .readableWidth()
        }
        .navigationTitle("Reviews")
    }
}

private struct CatalogQuestionsList: View {
    let questions: [CatalogQuestion]

    var body: some View {
        List {
            ForEach(Array(questions.enumerated()), id: \.offset) { _, question in
                Section {
                    if question.answers.isEmpty {
                        Text("No answers yet.").foregroundStyle(.secondary)
                    }
                    ForEach(Array(question.answers.enumerated()), id: \.offset) { _, answer in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(answer.a)
                            if let user = answer.user?.trimmedNonEmpty {
                                Text(user).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                } header: {
                    Text(question.question).textCase(nil).font(.subheadline.weight(.semibold))
                }
            }
        }
        .navigationTitle("Questions & Answers")
    }
}

private struct SimilarGearCard: View {
    let item: CatalogItem
    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            RemoteImage(url: item.primaryImage, contentMode: .fill, cornerRadius: 10) {
                CatalogArtwork(item: item, iconSize: 28)
            }
            .frame(width: 140, height: 110)
            Text(item.displayName)
                .font(.caption.weight(.semibold))
                .lineLimit(2)
                .frame(width: 140, alignment: .leading)
            Text([item.displayWeight(in: weightUnit).trimmedNonEmpty, item.displayPrice].compactMap { $0 }.joined(separator: " · "))
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .frame(width: 140)
        .contentShape(Rectangle())
    }
}

/// The actions a catalog product offers, for a row's right-click and
/// touch-and-hold menu.
struct CatalogItemActionsMenu: View {
    let item: CatalogItem
    let onAddToPack: () -> Void
    let onAddToGear: () -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext

    var body: some View {
        Button("Add to Pack", systemImage: "backpack", action: onAddToPack)
        if FeatureFlagStore.shared.isEnabled("enableGearInventory"),
           appState.gearVM.owned(catalogItemId: item.id, name: item.name) == nil {
            Button("Add to Gear Inventory", systemImage: "shippingbox", action: onAddToGear)
        }
        if FeatureFlagStore.shared.isEnabled("enableShoppingList"),
           appState.shoppingVM.existing(catalogItemId: item.id) == nil {
            Button("Add to Shopping List", systemImage: "cart.badge.plus") {
                UserAction.start {
                    _ = await appState.shoppingVM.add(ShoppingListItem.from(catalog: item), context: modelContext)
                    appState.catalogBanner = ActionBanner(message: "Added to your Shopping List.", systemImage: "cart.fill")
                }
            }
        }
        if !item.productUrl.isEmpty, let url = URL(string: item.productUrl) {
            ShareLink(item: url, subject: Text(item.displayName)) {
                Label("Share", systemImage: "square.and.arrow.up")
            }
        }
    }
}
