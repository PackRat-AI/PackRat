#if os(iOS)
import CryptoKit
import Foundation
import Testing
@testable import PackRat

@Suite("Portable offline map catalog")
struct PortableMapCatalogTests {
    private let digest = String(repeating: "a", count: 64)

    @Test func parsesAValidCatalogAndUsesExactByteCounts() throws {
        try withCatalog([region()]) { url in
            let catalog = try PortableMapCatalog.read(from: url)
            let map = try #require(catalog.regions.first)
            #expect(map.archive.integrity.bytes == 4_500_000_000)
            #expect(map.archive.integrity.sha256 == digest)
            #expect(map.bounds == [-105.5, 39.94, -105.19, 40.1])
        }
    }

    @Test func rejectsDuplicateIDsAndInsecureArchiveURLs() throws {
        try withCatalog([region(), region()]) { url in
            #expect(throws: PortableMapError.invalidCatalog) {
                try PortableMapCatalog.read(from: url)
            }
        }
        try withCatalog([region(scheme: "http")]) { url in
            #expect(throws: PortableMapError.invalidCatalog) {
                try PortableMapCatalog.read(from: url)
            }
        }
    }

    @Test func readsAnIntegrityRecordWrappedInABuildReceipt() throws {
        let json = """
        {"integrity":{"format":"pmtiles-v3","bytes":3000000,"sha256":"\(digest)"},"attribution":"Test source"}
        """
        try withDocument(json) { url in
            let (record, attribution) = try PortableMapArchive.readRecord(from: url)
            #expect(record.bytes == 3_000_000)
            #expect(attribution == "Test source")
        }
    }

    @Test func verifiesArchivesBeforeActivation() throws {
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: temporary) }
        let source = temporary.appendingPathComponent("map.pmtiles")

        // A header-only synthetic vector fixture for the install contract.
        // Rendering actual features is separately verified with the Boulder archive.
        var header = Data(repeating: 0, count: 127)
        header.replaceSubrange(0..<7, with: "PMTiles".utf8)
        header[7] = 3
        header[8] = 127
        header[16] = 1
        header[24] = 128
        header[32] = 1
        header[56] = 129
        let tileData = Data(UUID().uuidString.utf8)
        header[64] = UInt8(tileData.count)
        header[99] = 1
        header[101] = 14
        for (index, degrees) in [-105.5, 39.94, -105.19, 40.1].enumerated() {
            let offset = 102 + index * 4
            var fixedPoint = Int32((degrees * 10_000_000).rounded()).littleEndian
            withUnsafeBytes(of: &fixedPoint) {
                header.replaceSubrange(offset..<(offset + 4), with: $0)
            }
        }
        var archive = header + Data([0, 0]) + tileData
        let sha256 = SHA256.hash(data: archive).map { String(format: "%02x", $0) }.joined()
        let expected = PortableMapIntegrity(format: "pmtiles-v3", bytes: Int64(archive.count), sha256: sha256)
        archive[archive.count - 1] ^= 1

        try archive.write(to: source)
        #expect(throws: PortableMapError.archiveMismatch) {
            try PortableMapArchive.install(from: source, name: "Test archive", integrity: expected, attribution: nil)
        }
        #expect(try !PortableMapArchive.installedMaps().contains { $0.id == expected.sha256 })

        archive[archive.count - 1] ^= 1
        try archive.write(to: source)
        let map = try PortableMapArchive.install(from: source, name: "Test archive", integrity: expected, attribution: nil)
        defer { try? PortableMapArchive.delete(map) }
        #expect(map.zoom == 9)
        #expect(abs(map.longitude - (-105.345)) < 0.001)
        #expect(abs(map.latitude - 40.02) < 0.001)
        #expect(try Data(contentsOf: PortableMapArchive.url(for: map)) == archive)
        #expect(try PortableMapArchive.installedMaps().contains { $0.id == expected.sha256 })
    }

    @Test func rejectsMalformedReferenceGeometry() throws {
        let point = [-105.3, 40.02]
        let closedRing = [point, [-105.4, 40.04], [-105.6, 40.1], point]
        #expect(PortableMapOverlay.hasValidCoordinates(for: "Point", coordinates: point))
        #expect(PortableMapOverlay.hasValidCoordinates(for: "MultiLineString", coordinates: [[point, [-105.4, 40.04]]]))
        #expect(PortableMapOverlay.hasValidCoordinates(for: "MultiPolygon", coordinates: [[closedRing]]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "Point", coordinates: [true, false]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "Point", coordinates: [0, 91]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "Point", coordinates: [0, Double.infinity]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "LineString", coordinates: [point]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "MultiLineString", coordinates: [point, point]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "Polygon", coordinates: [Array(closedRing.dropFirst())]))
        #expect(!PortableMapOverlay.hasValidCoordinates(for: "MultiPolygon", coordinates: [closedRing]))
    }

    private func region(scheme: String = "https") -> String {
        """
        {"id":"boulder","name":"Boulder","bounds":[-105.5,39.94,-105.19,40.1],
         "archive":{"url":"\(scheme)://example.com/boulder.pmtiles","bytes":4500000000,
                    "sha256":"\(digest)","attribution":"Test source"}}
        """
    }

    private func withCatalog(_ entries: [String], body: (URL) throws -> Void) throws {
        try withDocument("""
        {"schemaVersion":1,"generatedAt":"2026-11-29T23:00:00Z","regions":[\(entries.joined(separator: ","))]}
        """, body: body)
    }

    private func withDocument(_ json: String, body: (URL) throws -> Void) throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).json")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data(json.utf8).write(to: url)
        try body(url)
    }
}
#endif
