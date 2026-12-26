import Foundation
import Testing
@testable import PackRat

/// Emergency contacts and check-ins belong to one account: another account's
/// stay on the device, dormant, and come back when it signs in again.
@Suite("SafetyCheckInStore ownership")
@MainActor
struct SafetyCheckInOwnershipTests {
    private func tempFile() -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("safety-ownership-\(UUID().uuidString).json")
    }

    private func writeLegacyFile(_ url: URL, contactName: String) throws {
        let json = """
        {"contacts":[{"id":"c1","name":"\(contactName)","phone":null,"email":"x@example.com","isDefault":true}],
         "active":{},"queue":[]}
        """
        try Data(json.utf8).write(to: url)
    }

    @Test("a file from before ownership belongs to the account signed in now")
    func legacyFileAdopted() throws {
        let url = tempFile()
        defer { try? FileManager.default.removeItem(at: url) }
        try writeLegacyFile(url, contactName: "Sam")

        let store = SafetyCheckInStore(fileURL: url, owner: "user-a")

        #expect(store.contacts.map(\.name) == ["Sam"])
    }

    @Test("another account's contacts stay dormant and return with it")
    func dormantAndRestored() throws {
        let url = tempFile()
        defer { try? FileManager.default.removeItem(at: url) }
        try writeLegacyFile(url, contactName: "Sam")
        let store = SafetyCheckInStore(fileURL: url, owner: "user-a")

        store.switchAccount(to: "user-b")
        #expect(store.contacts.isEmpty)
        #expect(store.queue.isEmpty)

        store.switchAccount(to: "user-a")
        #expect(store.contacts.map(\.name) == ["Sam"])

        // And it survives a relaunch as account A.
        let relaunched = SafetyCheckInStore(fileURL: url, owner: "user-a")
        #expect(relaunched.contacts.map(\.name) == ["Sam"])
        let asB = SafetyCheckInStore(fileURL: url, owner: "user-b")
        #expect(asB.contacts.isEmpty)
    }

    @Test("a deliberate sign-out deletes only that account's safety data")
    func discardIsScoped() throws {
        let url = tempFile()
        defer { try? FileManager.default.removeItem(at: url) }
        try writeLegacyFile(url, contactName: "Sam")
        let store = SafetyCheckInStore(fileURL: url, owner: "user-a")
        store.switchAccount(to: "user-b")

        store.discard(owner: "user-b")
        store.switchAccount(to: "user-a")
        #expect(store.contacts.map(\.name) == ["Sam"])

        store.discard(owner: "user-a")
        #expect(store.contacts.isEmpty)
        #expect(SafetyCheckInStore(fileURL: url, owner: "user-a").contacts.isEmpty)
    }
}
