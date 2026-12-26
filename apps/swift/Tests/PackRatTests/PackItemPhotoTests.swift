import Foundation
import Testing
@testable import PackRat

@Suite("Pack item photos")
struct PackItemPhotoTests {
    private func item(image: String?, userId: String?) -> PackItem {
        PackItem(
            id: "i1", packId: "p1", name: "Tent", description: nil, weight: 1200,
            weightUnit: .g, quantity: 1, category: nil, consumable: false, worn: false,
            image: image, notes: nil, catalogItemId: nil, userId: userId, deleted: false,
            isAIGenerated: nil, templateItemId: nil, createdAt: nil, updatedAt: nil
        )
    }

    private func encode(_ request: UpdatePackItemRequest) throws -> [String: Any] {
        let data = try JSONEncoder().encode(request)
        return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func request(image: PackItemPhotoEdit) -> UpdatePackItemRequest {
        UpdatePackItemRequest(
            name: "Tent", weight: nil, weightUnit: nil, quantity: nil, category: nil,
            consumable: nil, worn: nil, notes: nil, image: image
        )
    }

    @Test("uploaded photo resolves to the owner-prefixed R2 key Android uses")
    func uploadedPhotoReference() {
        #expect(item(image: "abc.jpg", userId: "u1").photoReference == "u1-abc.jpg")
    }

    @Test("catalog photo URLs and already-prefixed keys pass through")
    func passthroughReferences() {
        let url = "https://cdn.example.com/tent.jpg"
        #expect(item(image: url, userId: "u1").photoReference == url)
        #expect(item(image: "u1-abc.jpg", userId: "u1").photoReference == "u1-abc.jpg")
    }

    @Test("no photo resolves to nil")
    func noPhoto() {
        #expect(item(image: nil, userId: "u1").photoReference == nil)
        #expect(item(image: "", userId: "u1").photoReference == nil)
    }

    @Test("keep omits image, set sends it, remove sends explicit null")
    func updateEncoding() throws {
        #expect(try encode(request(image: .keep)).keys.contains("image") == false)
        #expect(try encode(request(image: .set("abc.jpg")))["image"] as? String == "abc.jpg")
        let removed = try encode(request(image: .remove))
        #expect(removed.keys.contains("image"))
        #expect(removed["image"] is NSNull)
    }

    @Test("a photo kept on the device resolves to its file and is readable back")
    func pendingPhotoReference() async throws {
        let entry = try PendingItemPhotos.save(Data([0xFF, 0xD8, 0xFF]))
        defer { PendingItemPhotos.remove(entry) }
        let reference = try #require(item(image: entry, userId: "u1").photoReference)
        #expect(reference.hasPrefix("file:"))
        #expect(PendingItemPhotos.data(for: entry) == Data([0xFF, 0xD8, 0xFF]))
    }

    @Test("resolve passes uploaded names through and drops a pending photo whose file is gone")
    func resolveWithoutUpload() async throws {
        #expect(try await PackItemPhotoUpload.resolve("abc.jpg", ownerId: "u1") == "abc.jpg")
        #expect(try await PackItemPhotoUpload.resolve(nil, ownerId: "u1") == nil)
        let missing = "\(PendingItemPhotos.prefix)gone.jpg"
        #expect(try await PackItemPhotoUpload.resolve(missing, ownerId: "u1") == nil)
    }

    @Test("pending entries cannot name a file outside their folder")
    func rejectsTraversal() {
        #expect(PendingItemPhotos.fileURL(for: "\(PendingItemPhotos.prefix)../x.jpg") == nil)
        #expect(PendingItemPhotos.fileURL(for: "\(PendingItemPhotos.prefix)a/b.jpg") == nil)
    }
}
