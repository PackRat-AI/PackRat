import Foundation

/// What an item edit does to the item's photo.
enum PackItemPhotoEdit: Equatable, Sendable {
    case keep
    case set(String)
    case remove
}

extension PackItem {
    /// The item's photo as something `RemoteImage` / `APIClient.resolvedImageURL`
    /// can load. Catalog photos are absolute URLs. An uploaded photo is stored the
    /// way Android stores it: `image` holds a bare file name and the R2 object
    /// lives at `{userId}-{fileName}` (apps/expo/lib/utils/buildImageUrl.ts), so
    /// both apps read each other's photos.
    var photoReference: String? {
        guard let image, !image.isEmpty else { return nil }
        if PendingItemPhotos.isPending(image) { return PendingItemPhotos.fileURL(for: image)?.absoluteString }
        if image.contains("://") { return image }
        guard let userId, !userId.isEmpty, !image.hasPrefix("\(userId)-") else { return image }
        return "\(userId)-\(image)"
    }
}

/// Item photos picked without signal, kept on disk until they upload.
///
/// A saved item names such a photo `pending-item-photo:<file>` in its `image`
/// field, locally and in its queued outbox payload. Only the file name is
/// stored, not a path: the app container moves between launches and updates.
enum PendingItemPhotos {
    static let prefix = "pending-item-photo:"
    /// Unreferenced files younger than this are kept: a queued write may still
    /// be waiting to upload one after a refresh replaced the local item.
    static let pruneAge: TimeInterval = 7 * 24 * 60 * 60

    private static var directory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("PendingItemPhotos", isDirectory: true)
    }

    static func isPending(_ entry: String?) -> Bool { entry?.hasPrefix(prefix) == true }

    /// Writes `jpeg` to disk and returns the entry naming it.
    static func save(_ jpeg: Data) throws -> String {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let name = "\(UUID().uuidString.lowercased()).jpg"
        try jpeg.write(to: directory.appendingPathComponent(name), options: .atomic)
        return "\(prefix)\(name)"
    }

    static func fileURL(for entry: String) -> URL? {
        guard isPending(entry) else { return nil }
        let name = String(entry.dropFirst(prefix.count))
        guard !name.isEmpty, !name.contains("/"), !name.contains("..") else { return nil }
        return directory.appendingPathComponent(name)
    }

    static func data(for entry: String) -> Data? {
        fileURL(for: entry).flatMap { try? Data(contentsOf: $0) }
    }

    static func remove(_ entry: String?) {
        guard let entry, let url = fileURL(for: entry) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    /// Deletes files no item references any more, once they are old enough that
    /// no queued write can still need them.
    static func prune(keeping referenced: Set<String>, now: Date = Date()) {
        let fm = FileManager.default
        guard let files = try? fm.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: [.contentModificationDateKey]
        ) else { return }
        for file in files where !referenced.contains("\(prefix)\(file.lastPathComponent)") {
            let modified = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?
                .contentModificationDate ?? .distantPast
            if now.timeIntervalSince(modified) > pruneAge { try? fm.removeItem(at: file) }
        }
    }
}

enum PackItemPhotoUpload {
    /// Turns an `image` value into one the server can store. A photo still on the
    /// device is uploaded and becomes its bare file name, matching Android's
    /// convention (R2 object `{ownerId}-{fileName}`). A pending photo whose file
    /// is gone is dropped. Anything else passes through.
    ///
    /// `asURL` stores the full public URL instead: in a shared pack the photo
    /// lives under the uploader's key, which an item added by someone else
    /// cannot point at by file name.
    static func resolve(_ image: String?, ownerId: String?, asURL: Bool = false) async throws -> String? {
        guard let image, PendingItemPhotos.isPending(image) else { return image }
        guard let jpeg = PendingItemPhotos.data(for: image) else { return nil }
        guard let ownerId, !ownerId.isEmpty else {
            throw PackRatError.httpError(statusCode: 401, message: "Sign in to upload item photos")
        }
        let fileName = "\(UUID().uuidString.lowercased()).jpg"
        // The presign route requires the object key to start with `{userId}-`.
        _ = try await UploadService.shared.upload(
            data: jpeg, fileName: "\(ownerId)-\(fileName)", mimeType: "image/jpeg"
        )
        return asURL ? "\(APIClient.r2PublicURL)/\(ownerId)-\(fileName)" : fileName
    }
}
