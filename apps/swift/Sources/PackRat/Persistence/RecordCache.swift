import Foundation

/// A per-account JSON snapshot of a server-backed list, so Gear Inventory and
/// the Shopping List open with the last known contents offline.
///
/// A file rather than SwiftData rows: the lists are small, read whole and
/// written whole, and the server copy is authoritative — this only bridges a
/// cold start without a network. Queued writes live in the outbox as usual.
struct RecordCache<Record: Codable> {
    let name: String
    var directory: URL = RecordCache.defaultDirectory

    static var defaultDirectory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("RecordCache", isDirectory: true)
    }

    private func url(owner: String) -> URL {
        let safe = owner.replacingOccurrences(of: "/", with: "_")
        return directory.appendingPathComponent("\(name)-\(safe).json")
    }

    func load(owner: String?) -> [Record]? {
        guard let owner, let data = try? Data(contentsOf: url(owner: owner)) else { return nil }
        return try? JSONDecoder().decode([Record].self, from: data)
    }

    func save(_ records: [Record], owner: String?) {
        guard let owner else { return }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let data = try JSONEncoder().encode(records)
            try data.write(to: url(owner: owner), options: .atomic)
        } catch {
            // A missed snapshot only costs the next offline cold start its
            // contents; the server copy is untouched.
        }
    }

    func clear(owner: String?) {
        guard let owner else { return }
        try? FileManager.default.removeItem(at: url(owner: owner))
    }
}
