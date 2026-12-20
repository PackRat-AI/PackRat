import Observation
import PhotosUI
import SwiftUI

/// The photo being edited on an item form: what the item had, what was picked
/// to replace it, and whether it was removed. Shared by the pack item and
/// template item forms so both offer the same photo controls.
@MainActor
@Observable
final class ItemPhotoDraft {
    /// The photo as saved on the item. Cleared by Remove Photo; replaced by a pick.
    var savedPhoto: String?
    var removedPhoto = false
    var pickedPhoto: FeedPhotoProcessing.Prepared?
    var pickerItem: PhotosPickerItem?
    var showingLibrary = false
    var showingCamera = false
    var showingFileImporter = false
    /// Set when a pick can't be used; the form shows it with its other errors.
    var error: String?

    init(savedPhoto: String? = nil) {
        self.savedPhoto = savedPhoto
    }

    /// True while a library pick is still loading. Save waits for it, or the
    /// item would save without the photo the user just chose.
    private(set) var isImporting = false
    /// Bumped by every new choice, so a slow library load that finishes after
    /// a newer pick or a removal is dropped rather than overwriting it.
    private var generation = 0

    var hasPhoto: Bool { pickedPhoto != nil || savedPhoto != nil }

    func remove() {
        generation += 1
        isImporting = false
        pickedPhoto = nil
        savedPhoto = nil
        removedPhoto = true
    }

    func importPicked(_ item: PhotosPickerItem) async {
        generation += 1
        let token = generation
        isImporting = true
        let data = try? await item.loadTransferable(type: Data.self)
        guard token == generation else { return }
        isImporting = false
        pickerItem = nil
        guard let data else {
            error = "That photo couldn't be added. It may still be downloading from iCloud."
            return
        }
        apply(data)
    }

    /// A photo from the camera or a file, which arrives without a wait.
    func use(_ data: Data) {
        generation += 1
        isImporting = false
        apply(data)
    }

    private func apply(_ data: Data) {
        guard let prepared = FeedPhotoProcessing.prepare(data) else {
            error = "That file isn't a photo PackRat can open."
            return
        }
        error = nil
        pickedPhoto = prepared
    }

    /// Keeps a newly picked photo on the device and says what the save does to
    /// the item's photo.
    func resolveEdit() throws -> PackItemPhotoEdit {
        if let pickedPhoto {
            return .set(try PendingItemPhotos.save(pickedPhoto.jpeg))
        }
        return removedPhoto ? .remove : .keep
    }
}

extension View {
    /// The library picker, camera and file importer behind an `ItemPhotoSection`.
    /// Attach once, outside the `Form`.
    func itemPhotoSources(_ draft: ItemPhotoDraft) -> some View {
        modifier(ItemPhotoSources(draft: draft))
    }
}

private struct ItemPhotoSources: ViewModifier {
    @Bindable var draft: ItemPhotoDraft

    func body(content: Content) -> some View {
        content
            .photosPicker(isPresented: $draft.showingLibrary, selection: $draft.pickerItem, matching: .images)
            .onChange(of: draft.pickerItem) { _, item in
                guard let item else { return }
                Task { await draft.importPicked(item) }
            }
            #if os(iOS)
            .fullScreenCover(isPresented: $draft.showingCamera) {
                WildlifeCameraView(
                    onCapture: { data in
                        draft.showingCamera = false
                        draft.use(data)
                    },
                    onCancel: { draft.showingCamera = false }
                )
                .ignoresSafeArea()
            }
            #endif
            #if os(macOS)
            .finderPhotoImport(isPresented: $draft.showingFileImporter) { datas in
                if let data = datas.first { draft.use(data) }
            }
            #endif
    }
}

/// The photo header of an item form. On iOS, Contacts-style: the photo
/// centred above the form with a Change Photo button under it. On the Mac,
/// Contacts' card editor: a small photo with the name beside it as a large
/// borderless title, so the form leaves the name field out there.
struct ItemPhotoSection: View {
    @Bindable var draft: ItemPhotoDraft
    @Binding var name: String
    var focus: FocusState<Bool>.Binding
    /// Accessibility identifier prefix, e.g. `pack_item` → `pack_item_photo`.
    var identifierPrefix: String

    #if os(macOS)
    @State private var showingOptions = false
    @State private var hovering = false
    private static let placeholderSymbolSize: CGFloat = 24
    #else
    private static let placeholderSymbolSize: CGFloat = 36
    #endif

    #if os(macOS)
    var body: some View {
        Section {
            HStack(spacing: 14) {
                Button { showingOptions = true } label: {
                    thumbnail
                        .frame(width: 64, height: 64)
                        .overlay(alignment: .bottom) {
                            if hovering {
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
                .onHover { hovering = $0 }
                .help(draft.hasPhoto ? "Change Photo" : "Add Photo")
                .accessibilityLabel(draft.hasPhoto ? "Change Photo" : "Add Photo")
                .accessibilityIdentifier("\(identifierPrefix)_photo")
                .popover(isPresented: $showingOptions, arrowEdge: .bottom) { options }

                TextField("Name", text: $name, prompt: Text("Item Name"))
                    .labelsHidden()
                    .textFieldStyle(.plain)
                    .font(.title2.weight(.semibold))
                    .focused(focus)
                    .onSubmit { focus.wrappedValue = false }
                    .accessibilityIdentifier("\(identifierPrefix)_name")
                    .accessibilityLabel("Name")
            }
            .padding(.vertical, 6)
        }
    }

    private var options: some View {
        VStack(alignment: .leading, spacing: 0) {
            PhotoOptionRow(title: "Choose from Library…", systemImage: "photo.on.rectangle") {
                closeOptions { draft.showingLibrary = true }
            }
            PhotoOptionRow(title: "Choose File…", systemImage: "folder") {
                closeOptions { draft.showingFileImporter = true }
            }
            if draft.hasPhoto {
                Divider().padding(.vertical, 4)
                PhotoOptionRow(title: "Remove Photo", systemImage: "trash", isDestructive: true) {
                    closeOptions { draft.remove() }
                }
            }
        }
        .padding(6)
        .frame(width: 230)
    }

    /// The picker and file panel refuse to open while the popover is still on
    /// screen, so dismiss it first and act on the next run loop turn.
    private func closeOptions(then action: @escaping () -> Void) {
        showingOptions = false
        DispatchQueue.main.async(execute: action)
    }
    #else
    var body: some View {
        Section {
            VStack(spacing: 12) {
                menu {
                    thumbnail
                        .frame(width: 120, height: 120)
                        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                }
                .accessibilityHidden(true)

                menu {
                    Text(draft.hasPhoto ? "Change Photo" : "Add Photo")
                        .font(.body.weight(.semibold))
                }
                .accessibilityIdentifier("\(identifierPrefix)_photo")
            }
            .frame(maxWidth: .infinity)
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
        }
    }

    private func menu<Label: View>(@ViewBuilder label: () -> Label) -> some View {
        Menu {
            Button("Choose from Library", systemImage: "photo.on.rectangle") {
                draft.showingLibrary = true
            }
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("Take Photo", systemImage: "camera") { draft.showingCamera = true }
            }
            if draft.hasPhoto {
                Divider()
                Button("Remove Photo", systemImage: "trash", role: .destructive) {
                    draft.remove()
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
    #endif

    @ViewBuilder
    private var thumbnail: some View {
        if let picked = draft.pickedPhoto {
            Image(decorative: picked.preview, scale: 1)
                .resizable()
                .scaledToFill()
        } else {
            RemoteImage(url: draft.savedPhoto, contentMode: .fill) {
                ZStack {
                    Rectangle().fill(.fill.secondary)
                    Image(systemName: "photo")
                        .font(.system(size: Self.placeholderSymbolSize))
                        .foregroundStyle(.secondary)
                }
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
