import PhotosUI
import SwiftData
import SwiftUI

/// Add or edit one piece of owned gear. On add it arrives prefilled from the
/// catalog (or with just a typed name), and says so when the product is
/// already in the inventory, offering to raise that item's quantity instead.
struct GearItemFormView: View {
    enum Mode {
        case add(GearItem)
        case edit(GearItem)
    }

    let mode: Mode
    let viewModel: GearInventoryViewModel
    /// Called with the saved item after Save.
    var onSaved: (GearItem) -> Void = { _ in }
    /// False when pushed inside another sheet's stack (`AddGearFlow`).
    var embedsInStack = true

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(AuthManager.self) private var authManager

    @State private var draft: GearItem
    @State private var weightText: String
    @State private var priceText: String
    @State private var hasPurchaseDate: Bool
    @State private var purchaseDate: Date
    @State private var photoItem: PhotosPickerItem?
    @State private var isUploadingPhoto = false
    @State private var isSaving = false
    @State private var alertMessage: String?
    @FocusState private var focusedField: Field?

    private enum Field: Hashable { case name, category, brand, weight, price, notes }

    init(mode: Mode, viewModel: GearInventoryViewModel, embedsInStack: Bool = true,
         onSaved: @escaping (GearItem) -> Void = { _ in }) {
        self.mode = mode
        self.viewModel = viewModel
        self.embedsInStack = embedsInStack
        self.onSaved = onSaved
        let item: GearItem
        switch mode {
        case .add(let prefill), .edit(let prefill): item = prefill
        }
        _draft = State(initialValue: item)
        _weightText = State(initialValue: item.weight > 0 ? Self.number(item.weight) : "")
        _priceText = State(initialValue: item.purchasePrice.map(Self.number) ?? "")
        _hasPurchaseDate = State(initialValue: item.purchaseDateValue != nil)
        _purchaseDate = State(initialValue: item.purchaseDateValue ?? .now)
    }

    private var isEditing: Bool {
        if case .edit = mode { return true }
        return false
    }

    /// The owned item this add duplicates, if any.
    private var alreadyOwned: GearItem? {
        guard !isEditing else { return nil }
        // The item this form just saved is not a duplicate of itself.
        guard let owned = viewModel.owned(catalogItemId: draft.catalogItemId, name: draft.name),
              owned.id != draft.id else { return nil }
        return owned
    }

    private var isValid: Bool {
        !draft.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !(draft.category ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var categorySuggestions: [String] {
        let used = GearInventoryLogic.categories(in: viewModel.items, includingRetired: true)
            .filter { $0 != GearItem.uncategorized }
        let current = (draft.category ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return Array(used.filter { $0.caseInsensitiveCompare(current) != .orderedSame }.prefix(8))
    }

    var body: some View {
        if embedsInStack {
            NavigationStack { content }
                .formSheetSize(minWidth: 520, minHeight: 620)
        } else {
            content
        }
    }

    private var content: some View {
        form
            .navigationTitle(isEditing ? "Edit Gear" : "Add Gear")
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
                        .disabled(!isValid || isSaving || isUploadingPhoto)
                        .keyboardShortcut(.defaultAction)
                        .accessibilityIdentifier("gear_form_save")
                }
            }
            .alert("Couldn’t Add Photo", isPresented: Binding(
                get: { alertMessage != nil }, set: { if !$0 { alertMessage = nil } }
            )) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(alertMessage ?? "")
            }
    }

    private var form: some View {
        Form {
            if let owned = alreadyOwned {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Label("This is already in your gear.", systemImage: "checkmark.seal.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.green)
                        Text("You have \(owned.quantity) of these. You can add to that instead of making a second entry.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Button("Increase Quantity to \(owned.quantity + draft.quantity)") {
                            increase(owned)
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .accessibilityIdentifier("gear_form_increase_quantity")
                    }
                    .padding(.vertical, 4)
                }
            }

            Section {
                HStack(spacing: 14) {
                    photo
                    VStack(alignment: .leading, spacing: 6) {
                        TextField("Name", text: $draft.name)
                            .font(.headline)
                            .focused($focusedField, equals: .name)
                            .accessibilityIdentifier("gear_form_name")
                        TextField("Brand", text: optional(\.brand))
                            .focused($focusedField, equals: .brand)
                    }
                }
            }

            Section {
                TextField("Category", text: optional(\.category))
                    .focused($focusedField, equals: .category)
                    .accessibilityIdentifier("gear_form_category")
                if !categorySuggestions.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(categorySuggestions, id: \.self) { suggestion in
                                Button(suggestion) { draft.category = suggestion }
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(Color.accentColor.opacity(0.1), in: Capsule())
                                    .foregroundStyle(Color.accentColor)
                                    .buttonStyle(.plain)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
            } header: {
                Text("Category")
            } footer: {
                Text("Gear is grouped by category in your inventory and in packs.")
            }

            Section("Weight and Quantity") {
                HStack {
                    TextField("Weight", text: $weightText)
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                        .focused($focusedField, equals: .weight)
                        .accessibilityIdentifier("gear_form_weight")
                    Picker("Unit", selection: $draft.weightUnit) {
                        ForEach(WeightUnit.allCases, id: \.self) { unit in
                            Text(unit.rawValue).tag(unit)
                        }
                    }
                    .labelsHidden()
                    .pickerStyle(.segmented)
                    .frame(maxWidth: 200)
                }
                Stepper(value: $draft.quantity, in: 1...999) {
                    LabeledContent("Quantity", value: "\(draft.quantity)")
                }
            }

            Section("Purchase") {
                TextField("Price paid", text: $priceText)
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                    .focused($focusedField, equals: .price)
                Toggle("Purchase Date", isOn: $hasPurchaseDate.animation())
                if hasPurchaseDate {
                    DatePicker("Date", selection: $purchaseDate, in: ...Date.now, displayedComponents: .date)
                }
            }

            Section("Notes") {
                TextField("Anything worth remembering", text: optional(\.notes), axis: .vertical)
                    .lineLimit(3...8)
                    .focused($focusedField, equals: .notes)
            }

            if isEditing {
                Section {
                    Picker("Status", selection: $draft.status) {
                        ForEach(GearItemStatus.allCases, id: \.self) { Text($0.label).tag($0) }
                    }
                } footer: {
                    Text("Retired gear stays in your records but leaves the main list and pack suggestions.")
                }
            }
        }
        .packRatFormStyle()
        #if os(iOS)
        .scrollDismissesKeyboard(.interactively)
        #endif
        .onChange(of: photoItem) { _, item in
            guard let item else { return }
            Task { await uploadPhoto(item) }
        }
    }

    private var photo: some View {
        PhotosPicker(selection: $photoItem, matching: .images) {
            ZStack {
                RemoteImage(url: draft.image, contentMode: .fill, cornerRadius: 12) {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(.tint.opacity(0.12))
                        .overlay {
                            Image(systemName: "camera.fill").foregroundStyle(.tint)
                        }
                }
                if isUploadingPhoto {
                    RoundedRectangle(cornerRadius: 12, style: .continuous).fill(.black.opacity(0.35))
                    ProgressView().tint(.white)
                }
            }
            .frame(width: 72, height: 72)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(draft.image == nil ? "Add Photo" : "Change Photo")
    }

    private func optional(_ keyPath: WritableKeyPath<GearItem, String?>) -> Binding<String> {
        Binding(
            get: { draft[keyPath: keyPath] ?? "" },
            set: { draft[keyPath: keyPath] = $0.isEmpty ? nil : $0 }
        )
    }

    private func uploadPhoto(_ item: PhotosPickerItem) async {
        guard let userId = authManager.currentUser?.id else { return }
        isUploadingPhoto = true
        defer {
            isUploadingPhoto = false
            photoItem = nil
        }
        do {
            guard let data = try await item.loadTransferable(type: Data.self),
                  let prepared = FeedPhotoProcessing.prepare(data) else {
                alertMessage = "That photo couldn’t be opened. Try a different one."
                return
            }
            let key = try await UploadService.shared.upload(
                data: prepared.jpeg, fileName: "\(userId)-\(UUID().uuidString).jpg", mimeType: "image/jpeg"
            )
            draft.image = key
        } catch {
            alertMessage = NetworkMonitor.shared.isConnected
                ? "The photo didn’t upload. Try again."
                : "Photos need a connection to upload. Try again when you’re back online."
        }
    }

    private func finalized() -> GearItem {
        var item = draft
        item.name = item.name.trimmingCharacters(in: .whitespacesAndNewlines)
        item.category = item.category?.trimmingCharacters(in: .whitespacesAndNewlines)
        item.brand = item.brand?.trimmingCharacters(in: .whitespacesAndNewlines).trimmedNonEmpty
        item.notes = item.notes?.trimmingCharacters(in: .whitespacesAndNewlines).trimmedNonEmpty
        item.weight = Self.parse(weightText) ?? 0
        item.purchasePrice = Self.parse(priceText)
        item.purchaseDate = hasPurchaseDate ? purchaseDate.iso8601String() : nil
        return item
    }

    private func save() {
        let item = finalized()
        isSaving = true
        UserAction.start {
            let saved: GearItem
            if isEditing {
                await viewModel.update(item, context: modelContext)
                saved = item
            } else {
                saved = await viewModel.add(item, context: modelContext)
            }
            onSaved(saved)
            dismiss()
        }
    }

    private func increase(_ owned: GearItem) {
        var updated = owned
        updated.quantity = min(999, owned.quantity + draft.quantity)
        isSaving = true
        UserAction.start {
            await viewModel.update(updated, context: modelContext)
            onSaved(updated)
            dismiss()
        }
    }

    static func number(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0...2)).grouping(.never))
    }

    static func parse(_ text: String) -> Double? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if let value = Double(trimmed.replacingOccurrences(of: ",", with: ".")) { return max(0, value) }
        return nil
    }
}

/// Add flow: catalog search first, then the prefilled form.
struct AddGearFlow: View {
    let viewModel: GearInventoryViewModel
    var onSaved: (GearItem) -> Void = { _ in }

    @Environment(\.dismiss) private var dismiss
    @State private var path: [GearItem] = []

    var body: some View {
        NavigationStack(path: $path) {
            CatalogSearchPicker(
                badge: { item in viewModel.owned(catalogItemId: item.id, name: item.name) != nil ? "Owned" : nil },
                onPick: { path.append(GearItem.from(catalog: $0)) },
                onManual: { path.append(GearItem(name: $0)) }
            )
            .navigationTitle("Add Gear")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .navigationDestination(for: GearItem.self) { prefill in
                GearItemFormView(mode: .add(prefill), viewModel: viewModel, embedsInStack: false) { saved in
                    onSaved(saved)
                    dismiss()
                }
            }
        }
        .formSheetSize(minWidth: 520, minHeight: 620)
    }
}
