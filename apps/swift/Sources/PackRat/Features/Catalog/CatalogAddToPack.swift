import SwiftData
import SwiftUI

/// What one Add to Pack did, so the banner's Undo (and ⌘Z) can take it back.
struct CatalogAddResult {
    let packId: String
    let packName: String
    /// The new pack entry, when one was created.
    var createdPackItemId: String?
    /// The existing entry whose quantity was raised, and what it was before.
    var bumped: (itemId: String, previousQuantity: Int)?
    /// Gear this add put into the inventory.
    var createdGearId: String?
}

@MainActor
enum CatalogAddToPack {
    /// Takes back an add: the entry it made (or the quantity it raised), and
    /// the inventory item if this add created it.
    static func undo(_ result: CatalogAddResult, appState: AppState, context: ModelContext?) async {
        let packs = appState.packsVM
        if let bumped = result.bumped,
           let item = packs.pack(withId: result.packId)?.activeItems.first(where: { $0.id == bumped.itemId }) {
            try? await packs.updateItem(
                item.id, in: result.packId, name: item.name, weight: item.weight,
                weightUnit: item.weightUnit.rawValue, quantity: bumped.previousQuantity,
                category: item.category, consumable: item.consumable, worn: item.worn,
                notes: item.notes, context: context
            )
        }
        if let itemId = result.createdPackItemId {
            try? await packs.deleteItem(itemId, from: result.packId, context: context)
        }
        if let gearId = result.createdGearId {
            await appState.gearVM.delete(ids: [gearId], context: context)
        }
    }

    /// `onViewPack` pushes the pack onto the caller's stack, so backing out
    /// returns to the product.
    static func banner(for result: CatalogAddResult, appState: AppState, context: ModelContext?,
                       undoManager: UndoManager?, onViewPack: @escaping @MainActor (String) -> Void) -> ActionBanner {
        let takeBack: @MainActor () -> Void = {
            UserAction.start { await CatalogAddToPack.undo(result, appState: appState, context: context) }
        }
        undoManager?.registerAction("Add to Pack", undo: takeBack)
        return ActionBanner(
            message: "Added to \(result.packName).",
            systemImage: "backpack.fill",
            actions: [
                .init(title: "View Pack") { onViewPack(result.packId) },
                .init(title: "Undo", perform: takeBack),
            ]
        )
    }
}

/// Add to Pack for one catalog product: the pack picker (half height), then
/// the details step (full height). See docs/features/catalog-add-to-pack.md.
struct AddCatalogItemToPackSheet: View {
    let item: CatalogItem
    var onAdded: (CatalogAddResult) -> Void = { _ in }

    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @State private var path: [String] = []
    @State private var detent: PresentationDetent = .medium

    var body: some View {
        NavigationStack(path: $path) {
            PackPickerView(
                packsViewModel: appState.packsVM,
                alreadyHolds: { pack in pack.activeItems.contains { $0.catalogItemId == item.id } }
            ) { pack in
                path.append(pack.id)
            }
            .navigationTitle("Add to Pack")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .keyboardShortcut(.cancelAction)
                }
            }
            .navigationDestination(for: String.self) { packId in
                CatalogAddDetailsView(item: item, packId: packId) { result in
                    onAdded(result)
                    dismiss()
                }
            }
        }
        .onChange(of: path) { _, newPath in
            withAnimation { detent = newPath.isEmpty ? .medium : .large }
        }
        .presentationDetents([.medium, .large], selection: $detent)
        .formSheetSize(minWidth: 480, minHeight: 560)
    }
}

/// The details step: what is being added and where, then quantity, category,
/// worn, consumable, notes and whether it goes into Gear Inventory too.
struct CatalogAddDetailsView: View {
    let item: CatalogItem
    let packId: String
    let onAdded: (CatalogAddResult) -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit

    @State private var quantity = 1
    @State private var category: String
    @State private var worn = false
    @State private var consumable = false
    @State private var notes = ""
    @State private var addsToInventory = true
    @State private var isSaving = false
    @State private var error: String?
    /// What the pack and inventory held before Add, kept while the sheet
    /// closes so the add itself never shows as "already there".
    @State private var before: (entry: PackItem?, gear: GearItem?)?
    @FocusState private var focused: Field?

    private enum Field: Hashable { case quantity, category, notes }

    init(item: CatalogItem, packId: String, onAdded: @escaping (CatalogAddResult) -> Void) {
        self.item = item
        self.packId = packId
        self.onAdded = onAdded
        _category = State(initialValue: item.categories?.first?.catalogCategoryDisplayName ?? "")
    }

    private var pack: Pack? { appState.packsVM.pack(withId: packId) }

    private var existingEntry: PackItem? {
        if let before { return before.entry }
        return pack?.activeItems.first { $0.catalogItemId == item.id }
    }

    private var ownedGear: GearItem? {
        if let before { return before.gear }
        return appState.gearVM.owned(catalogItemId: item.id, name: item.name)
    }

    private var inventoryEnabled: Bool {
        FeatureFlagStore.shared.isEnabled("enableGearInventory")
    }

    private var suggestions: [String] {
        CatalogCategorySuggestions.make(
            catalogCategories: (item.categories ?? []).map(\.catalogCategoryDisplayName),
            packCategories: (pack?.activeItems ?? []).map(\.category)
        )
    }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 12) {
                    RemoteImage(url: item.primaryImage, contentMode: .fill, cornerRadius: 10) {
                        CatalogArtwork(item: item)
                    }
                    .frame(width: 60, height: 60)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.displayName).font(.headline).lineLimit(2)
                        Text([item.displayBrand, item.displayWeight(in: weightUnit).trimmedNonEmpty]
                            .compactMap { $0 }.joined(separator: " · "))
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        if let pack {
                            Label("Going into \(pack.name)", systemImage: "backpack")
                                .font(.caption)
                                .foregroundStyle(.tint)
                        }
                    }
                }
            }

            if let existing = existingEntry {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Label("This pack already has \(existing.quantity == 1 ? "one" : "\(existing.quantity)").",
                              systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.green)
                        Text("Add Another raises that entry’s quantity. Add makes a separate entry.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Button("Add Another") { bump(existing) }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(isSaving)
                            .accessibilityIdentifier("catalog_add_another")
                    }
                    .padding(.vertical, 4)
                }
            }

            Section {
                HStack {
                    Text("Quantity")
                    Spacer()
                    Button { quantity = max(1, quantity - 1) } label: {
                        Image(systemName: "minus.circle.fill").font(.title3)
                    }
                    .buttonStyle(.borderless)
                    .disabled(quantity <= 1)
                    .accessibilityLabel("Decrease quantity")
                    TextField("Quantity", value: $quantity, format: .number)
                        .labelsHidden()
                        .multilineTextAlignment(.center)
                        .frame(width: 56)
                        .focused($focused, equals: .quantity)
                        #if os(iOS)
                        .keyboardType(.numberPad)
                        #endif
                        .onChange(of: quantity) { _, value in
                            if value < 1 { quantity = 1 } else if value > 999 { quantity = 999 }
                        }
                        .accessibilityIdentifier("catalog_add_quantity")
                    Button { quantity = min(999, quantity + 1) } label: {
                        Image(systemName: "plus.circle.fill").font(.title3)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Increase quantity")
                }
            }

            Section("Category") {
                TextField("Category", text: $category)
                    .focused($focused, equals: .category)
                    .accessibilityIdentifier("catalog_add_category_field")
                if !suggestions.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(suggestions, id: \.self) { suggestion in
                                FilterChip(
                                    title: suggestion,
                                    isOn: CatalogCategorySuggestions.matches(suggestion, category)
                                ) { category = suggestion }
                                .accessibilityIdentifier("catalog_add_category_chip_\(suggestion)")
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
            }

            Section {
                Toggle(isOn: $worn) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Worn")
                        Text("Worn rather than carried, so it stays out of the carried weight.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                Toggle(isOn: $consumable) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Consumable")
                        Text("Used up during the trip, such as food or fuel.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }

            Section("Notes") {
                TextField("Anything specific to this trip", text: $notes, axis: .vertical)
                    .lineLimit(2...6)
                    .focused($focused, equals: .notes)
            }

            if inventoryEnabled {
                Section {
                    if let owned = ownedGear {
                        Label {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("In your Gear Inventory")
                                Text("The pack will use the \(owned.name) you already own.")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        } icon: {
                            Image(systemName: "checkmark.seal.fill").foregroundStyle(.green)
                        }
                    } else {
                        Toggle(isOn: $addsToInventory) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Add to Gear Inventory")
                                Text("Keeps it with the rest of the gear you own.")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .accessibilityIdentifier("catalog_add_inventory_toggle")
                    }
                }
            }

            if let error {
                Section { InlineErrorView(message: error) }
            }
        }
        .packRatFormStyle()
        #if os(iOS)
        .scrollDismissesKeyboard(.interactively)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .navigationTitle("Details")
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Add") { add() }
                    .disabled(isSaving)
                    .keyboardShortcut(.defaultAction)
                    .accessibilityIdentifier("catalog_add_confirm")
            }
        }
    }

    private var trimmedCategory: String? {
        category.trimmingCharacters(in: .whitespacesAndNewlines).trimmedNonEmpty
    }

    private func add() {
        guard let pack else { return }
        before = (existingEntry, ownedGear)
        isSaving = true
        error = nil
        UserAction.start {
            defer { isSaving = false }
            var result = CatalogAddResult(packId: pack.id, packName: pack.name)
            var gearId = ownedGear?.id
            if inventoryEnabled, gearId == nil, addsToInventory {
                let gear = await appState.gearVM.add(GearItem.from(catalog: item), context: modelContext)
                gearId = gear.id
                result.createdGearId = gear.id
            }
            do {
                let added = try await appState.packsVM.addItem(
                    to: pack.id,
                    name: item.displayName,
                    weight: item.weight ?? 0,
                    weightUnit: item.weightUnit?.rawValue ?? WeightUnit.g.rawValue,
                    quantity: quantity,
                    category: trimmedCategory,
                    consumable: consumable,
                    worn: worn,
                    notes: notes.trimmedNonEmpty,
                    catalogItemId: item.id,
                    image: item.primaryImage,
                    gearItemId: gearId,
                    context: modelContext
                )
                result.createdPackItemId = added.id
                if let gearId { appState.gearVM.noteLinked(gearId: gearId, packId: pack.id) }
                onAdded(result)
            } catch {
                if let created = result.createdGearId {
                    await appState.gearVM.delete(ids: [created], context: modelContext)
                }
                before = nil
                self.error = error.localizedDescription
            }
        }
    }

    private func bump(_ existing: PackItem) {
        guard let pack else { return }
        before = (existingEntry, ownedGear)
        isSaving = true
        UserAction.start {
            defer { isSaving = false }
            do {
                try await appState.packsVM.updateItem(
                    existing.id, in: pack.id, name: existing.name, weight: existing.weight,
                    weightUnit: existing.weightUnit.rawValue, quantity: existing.quantity + quantity,
                    category: existing.category, consumable: existing.consumable, worn: existing.worn,
                    notes: existing.notes, context: modelContext
                )
                var result = CatalogAddResult(packId: pack.id, packName: pack.name)
                result.bumped = (existing.id, existing.quantity)
                onAdded(result)
            } catch {
                before = nil
                self.error = error.localizedDescription
            }
        }
    }
}
