import SwiftData
import SwiftUI

/// Add or edit a Shopping List entry.
struct ShoppingItemFormView: View {
    enum Mode {
        case add(ShoppingListItem)
        case edit(ShoppingListItem)
    }

    let mode: Mode
    let viewModel: ShoppingListViewModel
    let packsViewModel: PacksViewModel
    var embedsInStack = true
    var onSaved: (ShoppingListItem) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var draft: ShoppingListItem
    @State private var priceText: String
    @State private var isSaving = false
    @FocusState private var focused: Bool

    init(mode: Mode, viewModel: ShoppingListViewModel, packsViewModel: PacksViewModel,
         embedsInStack: Bool = true, onSaved: @escaping (ShoppingListItem) -> Void = { _ in }) {
        self.mode = mode
        self.viewModel = viewModel
        self.packsViewModel = packsViewModel
        self.embedsInStack = embedsInStack
        self.onSaved = onSaved
        let item: ShoppingListItem
        switch mode {
        case .add(let prefill), .edit(let prefill): item = prefill
        }
        _draft = State(initialValue: item)
        _priceText = State(initialValue: item.estimatedPrice.map(GearItemFormView.number) ?? "")
    }

    private var isEditing: Bool {
        if case .edit = mode { return true }
        return false
    }

    private var isValid: Bool { !draft.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    /// The entry already on the list for this product, when adding it again.
    private var alreadyListed: ShoppingListItem? {
        guard !isEditing, let catalogId = draft.catalogItemId else { return nil }
        // The entry this form just saved is not a duplicate of itself.
        guard let existing = viewModel.existing(catalogItemId: catalogId), existing.id != draft.id else { return nil }
        return existing
    }

    var body: some View {
        if embedsInStack {
            NavigationStack { content }
                .formSheetSize(minWidth: 500, minHeight: 560)
        } else {
            content
        }
    }

    private var content: some View {
        Form {
            if alreadyListed != nil {
                Section {
                    Label("This is already on your Shopping List.", systemImage: "cart.fill.badge.plus")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.tint)
                }
            }

            Section {
                HStack(spacing: 14) {
                    RemoteImage(url: draft.image, contentMode: .fill, cornerRadius: 10) {
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(.tint.opacity(0.12))
                            .overlay { Image(systemName: "cart").foregroundStyle(.tint) }
                    }
                    .frame(width: 56, height: 56)
                    VStack(alignment: .leading, spacing: 6) {
                        TextField("Name", text: $draft.name)
                            .font(.headline)
                            .focused($focused)
                            .accessibilityIdentifier("shopping_form_name")
                        TextField("Brand", text: optional(\.brand))
                    }
                }
                if !draft.displayWeight(in: weightUnit).isEmpty {
                    LabeledContent("Weight", value: draft.displayWeight(in: weightUnit))
                }
            }

            Section {
                TextField("Category", text: optional(\.category))
                Stepper(value: $draft.quantity, in: 1...999) {
                    LabeledContent("Quantity", value: "\(draft.quantity)")
                }
                TextField("Estimated price", text: $priceText)
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .accessibilityIdentifier("shopping_form_price")
            }

            Section {
                Picker("For Pack", selection: $draft.packId) {
                    Text("None").tag(String?.none)
                    ForEach(packsViewModel.packs.activePacks) { pack in
                        Text(pack.name).tag(String?.some(pack.id))
                    }
                }
            } footer: {
                Text("When you buy it, the pack’s entry links to your new gear.")
            }

            Section("Notes") {
                TextField("Size, colour, where you saw it", text: optional(\.notes), axis: .vertical)
                    .lineLimit(2...6)
            }
        }
        .packRatFormStyle()
        #if os(iOS)
        .scrollDismissesKeyboard(.interactively)
        #endif
        .navigationTitle(isEditing ? "Edit Item" : "Add to Shopping List")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .toolbar {
            if embedsInStack {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button(isEditing ? "Save" : "Add") { save() }
                    .disabled(!isValid || isSaving)
                    .keyboardShortcut(.defaultAction)
                    .accessibilityIdentifier("shopping_form_save")
            }
        }
        .onChange(of: draft.packId) { old, new in
            // A pack entry only belongs to the pack it came from.
            if old != new { draft.packItemId = nil }
        }
        .onAppear { if draft.name.isEmpty { focused = true } }
    }

    private func optional(_ keyPath: WritableKeyPath<ShoppingListItem, String?>) -> Binding<String> {
        Binding(
            get: { draft[keyPath: keyPath] ?? "" },
            set: { draft[keyPath: keyPath] = $0.isEmpty ? nil : $0 }
        )
    }

    private func save() {
        var item = draft
        item.name = item.name.trimmingCharacters(in: .whitespacesAndNewlines)
        item.brand = item.brand?.trimmedNonEmpty
        item.category = item.category?.trimmedNonEmpty
        item.notes = item.notes?.trimmedNonEmpty
        item.estimatedPrice = GearItemFormView.parse(priceText)
        isSaving = true
        UserAction.start {
            if isEditing {
                await viewModel.update(item, context: modelContext)
                onSaved(item)
            } else {
                onSaved(await viewModel.add(item, context: modelContext))
            }
            dismiss()
        }
    }
}

/// Add flow: catalog search first so the details fill in, with the typed name
/// kept as it is when the catalog doesn't have it.
struct AddShoppingItemFlow: View {
    let viewModel: ShoppingListViewModel
    let packsViewModel: PacksViewModel
    var onSaved: (ShoppingListItem) -> Void = { _ in }
    /// An existing entry the user picked again; the caller opens it.
    var onAlreadyListed: (ShoppingListItem) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @State private var path: [ShoppingListItem] = []

    var body: some View {
        NavigationStack(path: $path) {
            CatalogSearchPicker(
                badge: { viewModel.existing(catalogItemId: $0.id) != nil ? "On List" : nil },
                onPick: { item in
                    if let existing = viewModel.existing(catalogItemId: item.id) {
                        onAlreadyListed(existing)
                        dismiss()
                    } else {
                        path.append(ShoppingListItem.from(catalog: item))
                    }
                },
                onManual: { path.append(ShoppingListItem(name: $0)) }
            )
            .navigationTitle("Add an Item")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .navigationDestination(for: ShoppingListItem.self) { prefill in
                ShoppingItemFormView(
                    mode: .add(prefill), viewModel: viewModel, packsViewModel: packsViewModel, embedsInStack: false
                ) { saved in
                    onSaved(saved)
                    dismiss()
                }
            }
        }
        .formSheetSize(minWidth: 500, minHeight: 600)
    }
}
