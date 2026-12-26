import Foundation
import Testing
@testable import PackRat

/// Emergency contacts are managed with no signal: each change shows at once
/// and waits in the safety queue, ahead of any check-in that names it.
@Suite("SafetyCheckInStore offline contacts")
@MainActor
struct SafetyCheckInContactQueueTests {
    private func makeStore() -> (SafetyCheckInStore, URL) {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("safety-contacts-\(UUID().uuidString).json")
        return (SafetyCheckInStore(fileURL: url, owner: "user-a"), url)
    }

    private func contact(_ id: String, _ name: String, isDefault: Bool = false) -> EmergencyContact {
        EmergencyContact(id: id, name: name, phone: nil, email: "\(id)@example.com", isDefault: isDefault)
    }

    @Test("adding shows the contact at once, queued and marked waiting; the first is the default")
    func addIsLocal() throws {
        let (store, url) = makeStore()
        defer { try? FileManager.default.removeItem(at: url) }

        store.addContact(name: "Mom", phone: nil, email: "mom@example.com", isDefault: false)

        let added = try #require(store.contacts.first)
        #expect(added.name == "Mom")
        #expect(added.isDefault)
        #expect(store.queue == [.addContact(CreateEmergencyContactRequest(
            id: added.id, name: "Mom", phone: nil, email: "mom@example.com", isDefault: true
        ))])
        #expect(store.waitingContactIds == [added.id])
    }

    @Test("an edit applies locally and a new default clears the old one")
    func updateIsLocal() throws {
        let (store, url) = makeStore()
        defer { try? FileManager.default.removeItem(at: url) }
        store.addContact(name: "Mom", phone: nil, email: "mom@example.com", isDefault: true)
        store.addContact(name: "Sam", phone: nil, email: "sam@example.com", isDefault: false)
        let sam = try #require(store.contacts.last)

        store.updateContact(sam.id, name: "Sam R", phone: nil, email: "sam@example.com", isDefault: true)

        #expect(store.contacts.map(\.name) == ["Mom", "Sam R"])
        #expect(store.contacts.map(\.isDefault) == [false, true])
        #expect(store.queue.count == 3)
        if case .updateContact(let id, _) = store.queue.last { #expect(id == sam.id) } else { Issue.record("no update queued") }
    }

    @Test("removing a contact PackRat never received forgets it without a server call")
    func deleteUnsent() throws {
        let (store, url) = makeStore()
        defer { try? FileManager.default.removeItem(at: url) }
        store.addContact(name: "Mom", phone: nil, email: "mom@example.com", isDefault: false)
        let mom = try #require(store.contacts.first)
        store.updateContact(mom.id, name: "Mother", phone: nil, email: "mom@example.com", isDefault: true)

        store.deleteContact(mom.id)

        #expect(store.contacts.isEmpty)
        #expect(store.queue.isEmpty)
    }

    @Test("a check-in naming a waiting contact queues behind it")
    func startAfterContact() throws {
        let (store, url) = makeStore()
        defer { try? FileManager.default.removeItem(at: url) }
        store.addContact(name: "Mom", phone: nil, email: "mom@example.com", isDefault: false)
        let mom = try #require(store.contacts.first)

        store.start(
            tripId: "t1", tripName: "Enchantments", contacts: [mom],
            expectedReturnAt: Date().addingTimeInterval(3600), graceMinutes: 60,
            gear: [], trackingEnabled: false
        )

        #expect(store.queue.first?.contactId == mom.id)
        if case .start(_, let request) = store.queue.last {
            #expect(request.contactIds == [mom.id])
        } else {
            Issue.record("start not queued after the contact")
        }
        store.end(tripId: "t1", outcome: .cancel)
    }

    @Test("waiting changes stay on top of the server's list")
    func overlay() {
        let server = [contact("a", "Mom", isDefault: true), contact("b", "Sam")]
        let queue: [PendingSafetyOperation] = [
            .addContact(CreateEmergencyContactRequest(id: "c", name: "Ana", phone: nil, email: "c@example.com", isDefault: true)),
            .updateContact(contactId: "b", UpdateEmergencyContactRequest(name: "Sam R", phone: nil, email: "b@example.com", isDefault: false)),
            .deleteContact(contactId: "a"),
        ]

        let result = SafetyCheckInStore.overlay(queue, on: server)

        #expect(result.map(\.name) == ["Sam R", "Ana"])
        #expect(result.map(\.isDefault) == [false, true])
    }

    @Test("an edit to a contact removed elsewhere leaves the list, and its default, alone")
    func updateMissingContact() {
        let server = [contact("d", "Mom", isDefault: true)]
        let queue: [PendingSafetyOperation] = [
            .updateContact(contactId: "c", UpdateEmergencyContactRequest(name: "Sam", phone: nil, email: "c@example.com", isDefault: true)),
        ]

        let result = SafetyCheckInStore.overlay(queue, on: server)

        #expect(result == server)
    }

    @Test("queued contact writes survive a relaunch")
    func relaunch() throws {
        let (store, url) = makeStore()
        defer { try? FileManager.default.removeItem(at: url) }
        store.addContact(name: "Mom", phone: nil, email: "mom@example.com", isDefault: false)

        let relaunched = SafetyCheckInStore(fileURL: url, owner: "user-a")

        #expect(relaunched.contacts.map(\.name) == ["Mom"])
        #expect(relaunched.queue == store.queue)
    }
}
