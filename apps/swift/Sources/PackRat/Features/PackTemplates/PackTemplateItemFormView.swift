import SwiftUI

struct PackTemplateItemFormView: View {
    let viewModel: PackTemplatesViewModel
    let templateId: String
    var existingItem: PackTemplateItem? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(AuthManager.self) private var authManager
    @State private var photo: ItemPhotoDraft
    @State private var name: String
    @State private var weightText: String
    @State private var weightUnit: String
    @State private var quantity: Int
    @State private var category: String
    @State private var consumable: Bool
    @State private var worn: Bool
    @State private var notes: String
    @State private var isSaving = false
    @State private var error: String?
    @FocusState private var isInputFocused: Bool

    private var isEditing: Bool { existingItem != nil }
    private let weightUnits = ["g", "kg", "lb", "oz"]

    init(viewModel: PackTemplatesViewModel, templateId: String, existingItem: PackTemplateItem? = nil) {
        self.viewModel = viewModel
        self.templateId = templateId
        self.existingItem = existingItem
        _name = State(initialValue: existingItem?.name ?? "")
        _weightText = State(initialValue: String(format: "%.2f", existingItem?.weight ?? 0))
        _weightUnit = State(initialValue: existingItem?.weightUnit ?? "g")
        _quantity = State(initialValue: existingItem?.quantity ?? 1)
        _category = State(initialValue: existingItem?.category ?? "")
        _consumable = State(initialValue: existingItem?.consumable ?? false)
        _worn = State(initialValue: existingItem?.worn ?? false)
        _notes = State(initialValue: existingItem?.notes ?? "")
        _photo = State(initialValue: ItemPhotoDraft(savedPhoto: existingItem?.photoReference))
    }

    var body: some View {
        NavigationStack {
            Form {
                ItemPhotoSection(draft: photo, name: $name, focus: $isInputFocused, identifierPrefix: "template_item")

                Section("Item") {
                    #if os(iOS)
                    TextField("Name", text: $name)
                        .focused($isInputFocused)
                        .submitLabel(.done)
                        .onSubmit { isInputFocused = false }
                        .accessibilityIdentifier("template_item_name")
                    #endif
                    TextField("Notes", text: $notes, prompt: Text("Notes"), axis: .vertical)
                        .lineLimit(2...3)
                        .formMultilineField()
                        .focused($isInputFocused)
                }
                Section("Weight & Quantity") {
                    LabeledContent("Weight") {
                        HStack {
                        TextField("Weight", text: $weightText, prompt: Text("0"))
                            .labelsHidden()
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                            #if os(iOS)
                            .keyboardType(.decimalPad)
                            #endif
                            .focused($isInputFocused)
                        Picker("Unit", selection: $weightUnit) {
                            ForEach(weightUnits, id: \.self) { u in Text(u).tag(u) }
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                        .frame(maxWidth: 180)
                        }
                    }
                    Stepper("Quantity: \(quantity)", value: $quantity, in: 1...99)
                }
                Section {
                    TextField("Category", text: $category)
                        .focused($isInputFocused)
                        .submitLabel(.done)
                        .onSubmit { isInputFocused = false }
                    Toggle("Worn", isOn: $worn)
                    Toggle("Consumable", isOn: $consumable)
                } header: {
                    Text("Details")
                } footer: {
                    Text("Worn and consumable items are excluded from base weight totals.")
                }
                if let error = error ?? photo.error {
                    InlineErrorView(message: error).listRowBackground(Color.clear)
                }
            }
            .packRatFormStyle()
            .itemPhotoSources(photo)
            .dismissesKeyboardOnScroll()
            .keyboardDoneButton(isFocused: $isInputFocused)
            .navigationTitle(isEditing ? "Edit Item" : "Add Item")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isSaving ? "Saving…" : "Save") {
                        UserAction.start { await save() }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || isSaving || photo.isImporting)
                }
            }
        }
        .formSheetSize(minWidth: 540, minHeight: 520)
    }

    private func save() async {
        isSaving = true
        error = nil
        defer { isSaving = false }
        let trimmedName = name.trimmingCharacters(in: .whitespaces)
        let weight = Double(weightText) ?? 0
        let catOpt = category.trimmingCharacters(in: .whitespaces).isEmpty ? nil : category.trimmingCharacters(in: .whitespaces)
        let notesOpt = notes.trimmingCharacters(in: .whitespaces).isEmpty ? nil : notes.trimmingCharacters(in: .whitespaces)
        do {
            let photoEdit = try photo.resolveEdit()
            let ownerId = authManager.currentUser?.id
            if let item = existingItem {
                try await viewModel.updateItem(
                    inTemplate: templateId, itemId: item.id,
                    name: trimmedName, weight: weight, weightUnit: weightUnit,
                    quantity: quantity, category: catOpt, consumable: consumable, worn: worn, notes: notesOpt,
                    image: photoEdit, ownerId: ownerId
                )
            } else {
                let image: String? = if case .set(let value) = photoEdit { value } else { nil }
                _ = try await viewModel.addItem(
                    toTemplate: templateId, name: trimmedName, weight: weight, weightUnit: weightUnit,
                    quantity: quantity, category: catOpt, consumable: consumable, worn: worn, notes: notesOpt,
                    image: image, ownerId: ownerId
                )
            }
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
