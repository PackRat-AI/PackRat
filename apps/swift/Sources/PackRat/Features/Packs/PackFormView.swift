import SwiftUI
import SwiftData

struct PackFormView: View {
    let viewModel: PacksViewModel
    let existingPack: Pack?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext

    @State private var name = ""
    @State private var description = ""
    @State private var category = PackCategory.hiking.rawValue
    @State private var isPublic = false
    @State private var isLoading = false
    @State private var error: String?
    @FocusState private var isInputFocused: Bool

    private var isEditing: Bool { existingPack != nil }
    private var isValid: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty }

    init(viewModel: PacksViewModel, existingPack: Pack? = nil) {
        self.viewModel = viewModel
        self.existingPack = existingPack
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Details") {
                    TextField("Name", text: $name)
                        .focused($isInputFocused)
                        .submitLabel(.done)
                        .onSubmit { isInputFocused = false }
                        .accessibilityIdentifier("pack_name")
                        // Identifier stays for E2E selectors; the label is what
                        // VoiceOver reads, which would otherwise be "pack_name".
                        .accessibilityLabel("Name")
                    TextField("Description", text: $description, prompt: Text("Description"), axis: .vertical)
                        .lineLimit(3, reservesSpace: true)
                        .formMultilineField()
                        .focused($isInputFocused)
                        .accessibilityIdentifier("pack_description")
                        .accessibilityLabel("Description")
                }

                Section("Category") {
                    Picker("Category", selection: $category) {
                        Text("None").tag("")
                        ForEach(PackCategory.allCases, id: \.rawValue) { cat in
                            Label(cat.label, systemImage: cat.symbol).tag(cat.rawValue)
                        }
                    }
                    .accessibilityIdentifier("pack_category")
                    #if os(macOS)
                    .pickerStyle(.menu)
                    #endif
                }

                Section("Visibility") {
                    Toggle("Share publicly", isOn: $isPublic)
                }

                if let error {
                    Section {
                        InlineErrorView(message: error)
                    }
                }
            }
            .packRatFormStyle()
            .dismissesKeyboardOnScroll()
            .keyboardDoneButton(isFocused: $isInputFocused)
            .navigationTitle(isEditing ? "Edit Pack" : "New Pack")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isEditing ? "Save" : "Create") { submit() }
                        .disabled(!isValid || isLoading)
                }
            }
            .onAppear { prefill() }
        }
        .formSheetSize(minWidth: 500, minHeight: 400)
    }

    private func prefill() {
        guard let pack = existingPack else { return }
        name = pack.name
        description = pack.description ?? ""
        category = pack.category?.rawValue ?? ""
        isPublic = pack.isPublic
    }

    private func submit() {
        guard isValid, !isLoading else { return }
        isLoading = true
        error = nil
        UserAction.start {
            defer { isLoading = false }
            do {
                if let pack = existingPack {
                    try await viewModel.updatePack(
                        pack.id,
                        name: name.trimmingCharacters(in: .whitespaces),
                        description: description.isEmpty ? nil : description,
                        category: category.isEmpty ? nil : category,
                        isPublic: isPublic,
                        context: modelContext
                    )
                } else {
                    // Create never throws — offline writes queue for replay.
                    await viewModel.createPack(
                        name: name.trimmingCharacters(in: .whitespaces),
                        description: description.isEmpty ? nil : description,
                        category: category.isEmpty ? nil : category,
                        isPublic: isPublic,
                        context: modelContext
                    )
                }
                dismiss()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
