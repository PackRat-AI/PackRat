import PhotosUI
import SwiftData
import SwiftUI

struct PackItemFormView: View {
    let packId: String
    let viewModel: PacksViewModel
    let existingItem: PackItem?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(AuthManager.self) private var authManager

    @State private var name = ""
    @State private var weightText = ""
    @State private var weightUnit = "g"
    @State private var category = ""
    @State private var quantity = 1
    @State private var consumable = false
    @State private var worn = false
    @State private var notes = ""
    @State private var isLoading = false
    @State private var error: String?
    /// The photo as saved on the item. Cleared by Remove Photo; replaced by a pick.
    @State private var savedPhoto: String?
    @State private var removedPhoto = false
    @State private var pickedPhoto: FeedPhotoProcessing.Prepared?
    @State private var photoPickerItem: PhotosPickerItem?
    @State private var showingPhotoLibrary = false
    @State private var showingCamera = false
    @State private var showingFileImporter = false
    @State private var showingPhotoOptions = false
    @State private var photoHovering = false
    @FocusState private var isInputFocused: Bool

    private var isEditing: Bool { existingItem != nil }
    private var isValid: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty }

    init(packId: String, viewModel: PacksViewModel, existingItem: PackItem? = nil) {
        self.packId = packId
        self.viewModel = viewModel
        self.existingItem = existingItem
    }

    var body: some View {
        NavigationStack {
            formContent
                .navigationTitle(isEditing ? "Edit Item" : "Add Item")
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(isLoading ? "Saving…" : (isEditing ? "Save" : "Add")) { submit() }
                            .disabled(!isValid || isLoading)
                    }
                }
                .onAppear { prefill() }
                .photosPicker(isPresented: $showingPhotoLibrary, selection: $photoPickerItem, matching: .images)
                .onChange(of: photoPickerItem) { _, item in
                    guard let item else { return }
                    Task { await importPicked(item) }
                }
                #if os(iOS)
                .fullScreenCover(isPresented: $showingCamera) {
                    WildlifeCameraView(
                        onCapture: { data in
                            showingCamera = false
                            usePhoto(data)
                        },
                        onCancel: { showingCamera = false }
                    )
                    .ignoresSafeArea()
                }
                #endif
                #if os(macOS)
                .finderPhotoImport(isPresented: $showingFileImporter) { datas in
                    if let data = datas.first { usePhoto(data) }
                }
                #endif
        }
        .formSheetSize(minWidth: 540, minHeight: 560)
    }

    private var formContent: some View {
        Form {
            photoSection

            Section("Item") {
                #if os(iOS)
                nameField
                #endif

                Picker("Category", selection: $category) {
                    Text("None").tag("")
                    ForEach(PackCategory.allCases, id: \.rawValue) { cat in
                        Label(cat.label, systemImage: cat.symbol).tag(cat.rawValue)
                    }
                }
            }

            Section("Weight") {
                LabeledContent("Weight") {
                    HStack {
                        TextField("Weight", text: $weightText, prompt: Text("0"))
                            .labelsHidden()
                            .multilineTextAlignment(.trailing)
                            .frame(width: 72)
                            #if os(iOS)
                            .keyboardType(.decimalPad)
                            #endif
                            .focused($isInputFocused)
                            .accessibilityIdentifier("item_weight")
                            .accessibilityLabel("Weight")

                        Picker("Unit", selection: $weightUnit) {
                            ForEach(AppWeightUnit.allCases, id: \.rawValue) { u in
                                Text(u.label).tag(u.rawValue)
                            }
                        }
                        .labelsHidden()
                        .frame(width: 76)
                    }
                }

                Stepper("Quantity: \(quantity)", value: $quantity, in: 1...999)
            }

            Section {
                Toggle("Worn on body", isOn: $worn)
                Toggle("Consumable", isOn: $consumable)
            } header: {
                Text("Pack Weight")
            } footer: {
                Text("Worn and consumable items are tracked separately from base weight.")
            }

            Section("Notes") {
                TextField("Notes", text: $notes, prompt: Text("Notes"), axis: .vertical)
                    .lineLimit(3, reservesSpace: true)
                    .formMultilineField()
                    .focused($isInputFocused)
                    .accessibilityIdentifier("pack_item_notes")
                    .accessibilityLabel("Notes")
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
    }

    #if os(macOS)
    private static let placeholderSymbolSize: CGFloat = 24
    #else
    private static let placeholderSymbolSize: CGFloat = 36
    #endif

    private var hasPhoto: Bool { pickedPhoto != nil || savedPhoto != nil }

    private var nameField: some View {
        TextField("Name", text: $name)
            .textContentType(.name)
            .focused($isInputFocused)
            .submitLabel(.done)
            .onSubmit { isInputFocused = false }
            .accessibilityIdentifier("pack_item_name")
            // Identifier stays for E2E selectors; the label is what
            // VoiceOver reads, which would otherwise be the testID.
            .accessibilityLabel("Name")
    }

    #if os(macOS)
    /// Mac Contacts layout: a small photo on the left and the name beside it as
    /// a large borderless title. Hovering the photo shows Edit; clicking it opens
    /// a popover with the photo options, as Contacts' card editor does.
    private var photoSection: some View {
        Section {
            HStack(spacing: 14) {
                Button { showingPhotoOptions = true } label: {
                    photoThumbnail
                        .frame(width: 64, height: 64)
                        .overlay(alignment: .bottom) {
                            if photoHovering {
                                Text("Edit")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 3)
                                    .background(.black.opacity(0.5))
                            }
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
                .onHover { photoHovering = $0 }
                .help(hasPhoto ? "Change Photo" : "Add Photo")
                .accessibilityLabel(hasPhoto ? "Change Photo" : "Add Photo")
                .accessibilityIdentifier("pack_item_photo")
                .popover(isPresented: $showingPhotoOptions, arrowEdge: .bottom) { photoOptions }

                TextField("Name", text: $name, prompt: Text("Item Name"))
                    .labelsHidden()
                    .textFieldStyle(.plain)
                    .font(.title2.weight(.semibold))
                    .focused($isInputFocused)
                    .onSubmit { isInputFocused = false }
                    .accessibilityIdentifier("pack_item_name")
                    .accessibilityLabel("Name")
            }
            .padding(.vertical, 6)
        }
    }

    private var photoOptions: some View {
        VStack(alignment: .leading, spacing: 0) {
            PhotoOptionRow(title: "Choose from Library…", systemImage: "photo.on.rectangle") {
                closePhotoOptions { showingPhotoLibrary = true }
            }
            PhotoOptionRow(title: "Choose File…", systemImage: "folder") {
                closePhotoOptions { showingFileImporter = true }
            }
            if hasPhoto {
                Divider().padding(.vertical, 4)
                PhotoOptionRow(title: "Remove Photo", systemImage: "trash", isDestructive: true) {
                    closePhotoOptions {
                        pickedPhoto = nil
                        savedPhoto = nil
                        removedPhoto = true
                    }
                }
            }
        }
        .padding(6)
        .frame(width: 230)
    }

    /// The picker and file panel refuse to open while the popover is still on
    /// screen, so dismiss it first and act on the next run loop turn.
    private func closePhotoOptions(then action: @escaping () -> Void) {
        showingPhotoOptions = false
        DispatchQueue.main.async(execute: action)
    }
    #else
    /// Contacts-style header: the photo centred above the form, with a text
    /// button under it that opens the source menu. The photo opens the same menu.
    private var photoSection: some View {
        Section {
            VStack(spacing: 12) {
                photoMenu {
                    photoThumbnail
                        .frame(width: 120, height: 120)
                        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                }
                .accessibilityHidden(true)

                photoMenu {
                    Text(hasPhoto ? "Change Photo" : "Add Photo")
                        .font(.body.weight(.semibold))
                }
                .accessibilityIdentifier("pack_item_photo")
            }
            .frame(maxWidth: .infinity)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
        }
    }
    #endif

    private func photoMenu<Label: View>(@ViewBuilder label: () -> Label) -> some View {
        Menu {
            Button("Choose from Library", systemImage: "photo.on.rectangle") {
                showingPhotoLibrary = true
            }
            #if os(iOS)
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("Take Photo", systemImage: "camera") { showingCamera = true }
            }
            #elseif os(macOS)
            Button("Choose File…", systemImage: "folder") { showingFileImporter = true }
            #endif
            if hasPhoto {
                Divider()
                Button("Remove Photo", systemImage: "trash", role: .destructive) {
                    pickedPhoto = nil
                    savedPhoto = nil
                    removedPhoto = true
                }
            }
        } label: {
            label()
        }
        .menuStyle(.button)
        .buttonStyle(.borderless)
        .menuIndicator(.hidden)
        .fixedSize()
    }

    @ViewBuilder
    private var photoThumbnail: some View {
        if let pickedPhoto {
            Image(decorative: pickedPhoto.preview, scale: 1)
                .resizable()
                .scaledToFill()
        } else {
            RemoteImage(url: savedPhoto, contentMode: .fill) {
                ZStack {
                    Rectangle().fill(.fill.secondary)
                    Image(systemName: "photo")
                        .font(.system(size: Self.placeholderSymbolSize))
                        .foregroundStyle(.secondary)
                }
            }
        }
    }

    private func importPicked(_ item: PhotosPickerItem) async {
        defer { photoPickerItem = nil }
        guard let data = try? await item.loadTransferable(type: Data.self) else {
            error = "That photo couldn't be added. It may still be downloading from iCloud."
            return
        }
        usePhoto(data)
    }

    private func usePhoto(_ data: Data) {
        guard let prepared = FeedPhotoProcessing.prepare(data) else {
            error = "That file isn't a photo PackRat can open."
            return
        }
        error = nil
        pickedPhoto = prepared
    }

    /// Keeps a newly picked photo on the device and says what the save does to
    /// the item's photo. The upload happens with the save when there is signal,
    /// or later from the outbox when there is not.
    private func resolvePhotoEdit() throws -> PackItemPhotoEdit {
        if let pickedPhoto {
            return .set(try PendingItemPhotos.save(pickedPhoto.jpeg))
        }
        return removedPhoto ? .remove : .keep
    }

    private func prefill() {
        guard let item = existingItem else { return }
        name = item.name
        weightText = item.weight > 0 ? String(format: "%.0f", item.weight) : ""
        weightUnit = item.weightUnit.rawValue
        quantity = item.quantity
        category = item.category ?? ""
        consumable = item.consumable
        worn = item.worn
        notes = item.notes ?? ""
        savedPhoto = item.photoReference
    }

    private func submit() {
        guard isValid, !isLoading else { return }
        isLoading = true
        error = nil
        let weight = Double(weightText)
        UserAction.start {
            defer { isLoading = false }
            do {
                let photoEdit = try resolvePhotoEdit()
                let userId = authManager.currentUser?.id
                if let item = existingItem {
                    try await viewModel.updateItem(
                        item.id, in: packId,
                        name: name, weight: weight,
                        weightUnit: weight != nil ? weightUnit : nil,
                        quantity: quantity,
                        category: category.isEmpty ? nil : category,
                        consumable: consumable, worn: worn,
                        notes: notes.isEmpty ? nil : notes,
                        image: photoEdit, userId: userId,
                        context: modelContext
                    )
                } else {
                    let image: String? = if case .set(let value) = photoEdit { value } else { nil }
                    try await viewModel.addItem(
                        to: packId,
                        name: name, weight: weight,
                        weightUnit: weight != nil ? weightUnit : nil,
                        quantity: quantity,
                        category: category.isEmpty ? nil : category,
                        consumable: consumable, worn: worn,
                        notes: notes.isEmpty ? nil : notes,
                        image: image, userId: userId,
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

#if os(macOS)
/// A menu-like row for the photo popover: highlights in the accent colour
/// under the pointer, like a menu item.
private struct PhotoOptionRow: View {
    let title: String
    let systemImage: String
    var isDestructive = false
    let action: () -> Void
    @State private var hovering = false

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: systemImage)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .foregroundStyle(hovering ? Color.white : (isDestructive ? Color.red : Color.primary))
                .background(
                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                        .fill(hovering ? Color.accentColor : Color.clear)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
    }
}
#endif
