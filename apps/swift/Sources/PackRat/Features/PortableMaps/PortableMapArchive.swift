#if os(iOS)
import CryptoKit
import Foundation

struct PortableMapIntegrity: Codable, Equatable, Sendable {
    let format: String
    let bytes: Int64
    let sha256: String

    var isValid: Bool {
        format == "pmtiles-v3" && bytes >= 127 &&
            sha256.utf8.count == 64 && sha256.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
}

struct PortableMapCatalog: Codable, Sendable {
    let schemaVersion: Int
    let generatedAt: String
    let regions: [Region]

    struct Region: Codable, Identifiable, Sendable {
        let id: String
        let name: String
        let bounds: [Double]
        let archive: Archive

        struct Archive: Codable, Sendable {
            let url: URL
            let bytes: Int64
            let sha256: String
            let attribution: String

            var integrity: PortableMapIntegrity {
                .init(format: "pmtiles-v3", bytes: bytes, sha256: sha256)
            }
        }

        var isValid: Bool {
            !id.isEmpty && !name.isEmpty && !archive.attribution.isEmpty && archive.url.scheme?.lowercased() == "https" &&
                archive.url.host != nil && archive.url.user == nil && archive.url.password == nil &&
                archive.integrity.isValid && bounds.count == 4 &&
                (-180...180).contains(bounds[0]) && (-90...90).contains(bounds[1]) &&
                (-180...180).contains(bounds[2]) && (-90...90).contains(bounds[3]) &&
                bounds[0] < bounds[2] && bounds[1] < bounds[3]
        }
    }

    static func read(from url: URL) throws -> Self {
        let catalog = try JSONDecoder().decode(Self.self, from: readMapDocument(url))
        guard catalog.schemaVersion == 1, !catalog.generatedAt.isEmpty,
              catalog.regions.allSatisfy(\.isValid),
              Set(catalog.regions.map(\.id)).count == catalog.regions.count else {
            throw PortableMapError.invalidCatalog
        }
        return catalog
    }
}

struct InstalledPortableMap: Codable, Identifiable, Sendable {
    var id: String { integrity.sha256 }
    let name: String
    let integrity: PortableMapIntegrity
    let attribution: String?
    let longitude: Double
    let latitude: Double
    let zoom: Double
}

enum PortableMapError: LocalizedError, Equatable {
    case invalidCatalog, invalidRecord, archiveMismatch, unsupportedArchive, invalidResponse, invalidOverlay, documentTooLarge, insufficientStorage

    var errorDescription: String? {
        switch self {
        case .invalidCatalog: return String(localized: "This file is not a valid PackRat map catalog.")
        case .invalidRecord: return String(localized: "This file does not contain a valid PMTiles integrity record.")
        case .archiveMismatch: return String(localized: "The map file does not match its byte count or SHA-256.")
        case .unsupportedArchive: return String(localized: "Choose a Protomaps vector PMTiles v3 archive.")
        case .invalidResponse: return String(localized: "The map server did not return the requested archive.")
        case .invalidOverlay: return String(localized: "Choose a PackRat outdoor reference layer containing features and source details.")
        case .documentTooLarge: return String(localized: "This catalog or reference document exceeds 16 MiB. Choose a smaller document.")
        case .insufficientStorage: return String(localized: "Free up storage before saving this map. A download briefly needs space for both the downloaded file and the verified map.")
        }
    }
}

func readMapDocument(_ url: URL) throws -> Data {
    let file = try FileHandle(forReadingFrom: url)
    defer { try? file.close() }
    // Bound memory use for documents selected from external file providers.
    let limit = 16 * 1024 * 1024
    let data = try file.read(upToCount: limit + 1) ?? Data()
    guard data.count <= limit else { throw PortableMapError.documentTooLarge }
    return data
}

enum PortableMapArchive {
    private static let chunkSize = 1024 * 1024
    private static let archiveName = "map.pmtiles"
    private static let recordName = "map.json"

    private struct Receipt: Decodable {
        let integrity: PortableMapIntegrity
        let attribution: String?
    }

    static func readRecord(from url: URL) throws -> (PortableMapIntegrity, String?) {
        let data = try readMapDocument(url)
        let decoder = JSONDecoder()
        let record = try? decoder.decode(Receipt.self, from: data)
        guard let integrity = record?.integrity ?? (try? decoder.decode(PortableMapIntegrity.self, from: data)),
              integrity.isValid else {
            throw PortableMapError.invalidRecord
        }
        return (integrity, record?.attribution)
    }

    static func directory() throws -> URL {
        try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("PortableMapLibrary", isDirectory: true)
    }

    static func savedCatalog() throws -> PortableMapCatalog? {
        let url = try directory().appendingPathComponent("catalog.json")
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try PortableMapCatalog.read(from: url)
    }

    static func saveCatalog(_ catalog: PortableMapCatalog) throws {
        let root = try directory()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try JSONEncoder().encode(catalog).write(to: root.appendingPathComponent("catalog.json"), options: .atomic)
    }

    static func installedMaps() throws -> [InstalledPortableMap] {
        let root = try directory()
        guard FileManager.default.fileExists(atPath: root.path) else { return [] }
        let folders = try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
        return folders.compactMap { folder in
            guard let data = try? Data(contentsOf: folder.appendingPathComponent(recordName)),
                  let map = try? JSONDecoder().decode(InstalledPortableMap.self, from: data),
                  map.integrity.isValid, folder.lastPathComponent == map.id,
                  let size = try? folder.appendingPathComponent(archiveName).resourceValues(forKeys: [.fileSizeKey]).fileSize,
                  size == map.integrity.bytes else { return nil }
            return map
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func url(for map: InstalledPortableMap) throws -> URL {
        try directory().appendingPathComponent(map.id, isDirectory: true).appendingPathComponent(archiveName)
    }

    static func styleJSON(for map: InstalledPortableMap) throws -> String {
        guard let style = Bundle.main.url(forResource: "vector", withExtension: "json") else {
            throw CocoaError(.fileNoSuchFile)
        }
        let archive = try url(for: map)
        let values = try archive.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard values.isRegularFile == true, let bytes = values.fileSize, Int64(bytes) == map.integrity.bytes else {
            throw PortableMapError.archiveMismatch
        }
        let template = try String(contentsOf: style, encoding: .utf8)
        guard template.contains("ARCHIVE_URL_PLACEHOLDER") else { throw CocoaError(.fileReadCorruptFile) }
        return template.replacingOccurrences(of: "ARCHIVE_URL_PLACEHOLDER", with: "pmtiles://" + archive.absoluteString)
    }

    static func delete(_ map: InstalledPortableMap) throws {
        try FileManager.default.removeItem(at: directory().appendingPathComponent(map.id, isDirectory: true))
    }

    static func checkCapacity(bytes: Int64, downloading: Bool = false) throws {
        // A URLSession download and its staging copy coexist until activation.
        let (required, overflow) = bytes.multipliedReportingOverflow(by: downloading ? 2 : 1)
        guard !overflow else { throw PortableMapError.insufficientStorage }
        let keys: Set<URLResourceKey> = [.volumeAvailableCapacityForImportantUsageKey]
        let capacity = try? FileManager.default.temporaryDirectory.resourceValues(forKeys: keys)
        if let available = capacity?.volumeAvailableCapacityForImportantUsage, available < required {
            throw PortableMapError.insufficientStorage
        }
    }

    static func install(
        from source: URL,
        name: String,
        integrity: PortableMapIntegrity,
        attribution: String?
    ) throws -> InstalledPortableMap {
        guard integrity.isValid else { throw PortableMapError.invalidRecord }
        let root = try directory()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        var backupExcludedRoot = root
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try backupExcludedRoot.setResourceValues(values)
        let destination = root.appendingPathComponent(integrity.sha256, isDirectory: true)
        if let existing = try installedMaps().first(where: { $0.id == integrity.sha256 }) {
            return existing
        }

        try checkCapacity(bytes: integrity.bytes)
        let stage = root.appendingPathComponent(".stage-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: stage, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: stage) }
        let archiveURL = stage.appendingPathComponent(archiveName)
        let camera = try copyVerifiedArchive(from: source, to: archiveURL, integrity: integrity)
        let map = InstalledPortableMap(
            name: name,
            integrity: integrity,
            attribution: attribution,
            longitude: camera.longitude,
            latitude: camera.latitude,
            zoom: camera.zoom
        )
        try JSONEncoder().encode(map).write(to: stage.appendingPathComponent(recordName), options: .atomic)
        try Task.checkCancellation()
        if FileManager.default.fileExists(atPath: destination.path) {
            // The desired digest is already represented by an invalid or incomplete install.
            // Quarantine it and restore it if activation fails.
            let quarantined = root.appendingPathComponent(".stage-\(UUID().uuidString)", isDirectory: true)
            try FileManager.default.moveItem(at: destination, to: quarantined)
            do {
                try FileManager.default.moveItem(at: stage, to: destination)
                try? FileManager.default.removeItem(at: quarantined)
            } catch {
                try? FileManager.default.moveItem(at: quarantined, to: destination)
                throw error
            }
        } else {
            try FileManager.default.moveItem(at: stage, to: destination)
        }
        return map
    }

    static func removeAbandonedStages() throws {
        let root = try directory()
        guard FileManager.default.fileExists(atPath: root.path) else { return }
        for folder in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
            where folder.lastPathComponent.hasPrefix(".stage-") {
            try FileManager.default.removeItem(at: folder)
        }
    }

    private static func copyVerifiedArchive(
        from source: URL,
        to destination: URL,
        integrity: PortableMapIntegrity
    ) throws -> (longitude: Double, latitude: Double, zoom: Double) {
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        let header = try input.read(upToCount: 127) ?? Data()
        guard header.count == 127, header.starts(with: Data("PMTiles".utf8)),
              header[7] == 3, header[99] == 1 else {
            throw PortableMapError.unsupportedArchive
        }
        let camera = try initialCamera(in: header)
        for field in stride(from: 8, through: 56, by: 16) {
            let offset = header.withUnsafeBytes { UInt64(littleEndian: $0.loadUnaligned(fromByteOffset: field, as: UInt64.self)) }
            let length = header.withUnsafeBytes { UInt64(littleEndian: $0.loadUnaligned(fromByteOffset: field + 8, as: UInt64.self)) }
            let count = UInt64(integrity.bytes)
            guard (length == 0 && field == 40) || (offset >= 127 && offset <= count && length > 0 && length <= count - offset) else {
                throw PortableMapError.unsupportedArchive
            }
        }
        guard FileManager.default.createFile(atPath: destination.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
        let output = try FileHandle(forWritingTo: destination)
        defer { try? output.close() }
        try output.write(contentsOf: header)
        var sha256 = SHA256()
        sha256.update(data: header)
        var bytesRead = Int64(header.count)
        while let chunk = try input.read(upToCount: chunkSize), !chunk.isEmpty {
            try Task.checkCancellation()
            guard Int64(chunk.count) <= integrity.bytes - bytesRead else { throw PortableMapError.archiveMismatch }
            bytesRead += Int64(chunk.count)
            sha256.update(data: chunk)
            try output.write(contentsOf: chunk)
        }
        let digest = sha256.finalize().map { String(format: "%02x", $0) }.joined()
        guard bytesRead == integrity.bytes, digest == integrity.sha256 else { throw PortableMapError.archiveMismatch }
        try output.synchronize()
        return camera
    }

    private static func initialCamera(in header: Data) throws -> (longitude: Double, latitude: Double, zoom: Double) {
        func degrees(at offset: Int) -> Double {
            Double(Int32(littleEndian: header.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: offset, as: Int32.self) })) / 10_000_000
        }

        let longitude = degrees(at: 119)
        let latitude = degrees(at: 123)
        let centerZoom = header[118]
        let maxLatitude = 85.0511288
        guard (-180...180).contains(longitude), (-maxLatitude...maxLatitude).contains(latitude),
              header[100] <= centerZoom, centerZoom <= header[101], centerZoom <= 22 else {
            throw PortableMapError.unsupportedArchive
        }
        let archived = (longitude, latitude, Double(centerZoom))
        guard centerZoom == 0 else { return archived }

        let west = degrees(at: 102)
        let south = degrees(at: 106)
        let east = degrees(at: 110)
        let north = degrees(at: 114)
        guard -180 <= west, west < east, east <= 180,
              -maxLatitude <= south, south < north, north <= maxLatitude else { return archived }

        func mercator(_ latitude: Double) -> Double {
            log(tan(.pi / 4 + latitude * .pi / 360)) / (2 * .pi)
        }
        let minY = mercator(south)
        let maxY = mercator(north)
        let span = max((east - west) / 360, maxY - minY)
        // Use 60% of a world tile to leave margin on narrow phone displays.
        let zoom = min(Double(header[101]), 22, floor(log2(0.6 / span)))
        guard zoom > 0 else { return archived }
        let middleLatitude = atan(sinh((minY + maxY) * .pi)) * 180 / .pi
        return ((west + east) / 2, middleLatitude, zoom)
    }
}
#endif
