#if os(macOS)
import SwiftUI
import UniformTypeIdentifiers

/// Lets a Mac photo input take images from Finder as well as the Photos
/// library: an Open panel when `isPresented` flips on, and image files dropped
/// onto the view. Either way the caller gets the files' bytes, the same shape
/// `PhotosPickerItem.loadTransferable(type: Data.self)` gives it, so the rest
/// of each input's pipeline is untouched.
struct FinderPhotoImport: ViewModifier {
    @Binding var isPresented: Bool
    let allowsMultipleSelection: Bool
    let onImport: ([Data]) -> Void

    func body(content: Content) -> some View {
        content
            .fileImporter(
                isPresented: $isPresented,
                allowedContentTypes: [.image],
                allowsMultipleSelection: allowsMultipleSelection
            ) { result in
                guard let urls = try? result.get(), !urls.isEmpty else { return }
                deliver(urls)
            }
            .dropDestination(for: URL.self) { urls, _ in
                let images = urls.filter(Self.isImageFile)
                guard !images.isEmpty else { return false }
                deliver(allowsMultipleSelection ? images : Array(images.prefix(1)))
                return true
            }
    }

    private func deliver(_ urls: [URL]) {
        let datas = urls.compactMap(Self.readSecurityScoped)
        guard !datas.isEmpty else { return }
        onImport(datas)
    }

    static func isImageFile(_ url: URL) -> Bool {
        guard url.isFileURL, let type = UTType(filenameExtension: url.pathExtension) else { return false }
        return type.conforms(to: .image)
    }

    static func readSecurityScoped(_ url: URL) -> Data? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url), !data.isEmpty else { return nil }
        return data
    }
}

extension View {
    func finderPhotoImport(
        isPresented: Binding<Bool>,
        allowsMultipleSelection: Bool = false,
        onImport: @escaping ([Data]) -> Void
    ) -> some View {
        modifier(FinderPhotoImport(
            isPresented: isPresented,
            allowsMultipleSelection: allowsMultipleSelection,
            onImport: onImport
        ))
    }
}
#endif

#if os(macOS)
/// The Finder counterpart that sits beside a "Choose Photo" Photos picker on
/// the Mac.
struct ChooseFileButton: View {
    @Binding var isPresented: Bool
    var title = "Choose File…"

    var body: some View {
        Button {
            isPresented = true
        } label: {
            Label(title, systemImage: "folder")
        }
    }
}
#endif
