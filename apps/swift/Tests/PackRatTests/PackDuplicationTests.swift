import Foundation
import Testing
@testable import PackRat

private func pack(_ id: String, name: String = "Pack") -> Pack {
    Pack(id: id, userId: "u1", name: name, description: nil, category: .hiking,
         isPublic: false, image: nil, tags: nil, templateId: nil, deleted: false,
         isAIGenerated: nil, items: [], totalWeight: nil, baseWeight: nil,
         wornWeight: nil, consumableWeight: nil, createdAt: nil, updatedAt: nil)
}

@Suite("Explore and Duplicate endpoints")
struct ExploreDuplicateEndpointTests {
    @Test("Explore asks for other people's public packs with paging")
    func exploreEndpoint() throws {
        let ep = PackService.exploreEndpoint(limit: 50, offset: 100)
        #expect(ep.method == .get)
        #expect(ep.path == "/api/packs/explore")
        let items = try #require(ep.queryItems)
        let query = Dictionary(uniqueKeysWithValues: items.map { ($0.name, $0.value ?? "") })
        #expect(query == ["limit": "50", "offset": "100"])
        #expect(ep.requiresAuth)
    }

    @Test("Duplicate posts the client-chosen id for the copy")
    func duplicateEndpoint() throws {
        let ep = PackService.duplicateEndpoint(packId: "src-1", newId: "copy-1")
        #expect(ep.method == .post)
        #expect(ep.path == "/api/packs/src-1/duplicate")
        let body = try #require(ep.bodyData)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: String])
        #expect(json == ["id": "copy-1"])
    }
}

@Suite("PackDuplication")
struct PackDuplicationTests {
    @Test("classifies each failure the server can return", arguments: [
        (PackRatError.notFound, PackDuplication.FailureKind.unavailable),
        (PackRatError.httpError(statusCode: 404, message: "Pack not found"), .unavailable),
        (PackRatError.httpError(statusCode: 409, message: nil), .idConflict),
        (PackRatError.httpError(statusCode: 503, message: nil), .retryable),
        (PackRatError.httpError(statusCode: 429, message: nil), .retryable),
        (PackRatError.networkError(URLError(.notConnectedToInternet)), .retryable),
        (PackRatError.unauthorized, .signInRequired),
        (PackRatError.httpError(statusCode: 400, message: nil), .failed),
    ])
    func classify(error: PackRatError, expected: PackDuplication.FailureKind) {
        #expect(PackDuplication.classify(error) == expected)
    }

    @Test("only connection-type failures offer Try Again")
    func retryability() {
        #expect(PackDuplicationFailure.offline.isRetryable)
        #expect(!PackDuplicationFailure.unavailable.isRetryable)
        #expect(!PackDuplicationFailure.failed.isRetryable)
    }
}

@Suite("PacksViewModel duplicate")
struct PacksViewModelDuplicateTests {
    @Test("a duplicated pack lands at the top of My Packs")
    @MainActor func adoptsCopyAtTop() {
        let vm = PacksViewModel()
        vm.packs = [pack("a"), pack("b")]
        vm.adoptDuplicatedPack(pack("copy", name: "Trail (copy)"), requestedBy: "u1", currentOwner: "u1")
        #expect(vm.packs.map(\.id) == ["copy", "a", "b"])
        #expect(vm.pack(withId: "copy")?.name == "Trail (copy)")
    }

    @Test("a replayed duplicate replaces the earlier copy rather than listing it twice")
    @MainActor func replayDoesNotDuplicateRow() {
        let vm = PacksViewModel()
        vm.packs = [pack("a"), pack("copy", name: "Old")]
        vm.adoptDuplicatedPack(pack("copy", name: "Trail (copy)"), requestedBy: "u1", currentOwner: "u1")
        #expect(vm.packs.map(\.id) == ["copy", "a"])
        #expect(vm.packs.first?.name == "Trail (copy)")
    }

    @Test("a copy that returns after the account changed is not adopted")
    @MainActor func skipsCopyAfterAccountSwitch() {
        let vm = PacksViewModel()
        vm.packs = [pack("b-own")]
        let adopted = vm.adoptDuplicatedPack(
            pack("copy", name: "Trail (copy)"), requestedBy: "account-a", currentOwner: "account-b"
        )
        #expect(!adopted)
        #expect(vm.packs.map(\.id) == ["b-own"])
    }

    @Test("a copy that returns after sign-out is not adopted")
    @MainActor func skipsCopyAfterSignOut() {
        let vm = PacksViewModel()
        let adopted = vm.adoptDuplicatedPack(pack("copy"), requestedBy: "account-a", currentOwner: nil)
        #expect(!adopted)
        #expect(vm.packs.isEmpty)
    }

    @Test("a refresh in flight keeps a copy adopted while it ran")
    @MainActor func refreshKeepsLateAdoption() {
        let vm = PacksViewModel()
        vm.packs = [pack("a")]
        vm.adoptDuplicatedPack(pack("old-copy"), requestedBy: "u1", currentOwner: "u1")
        // The refresh starts here, then a second copy lands before it returns.
        let refreshStart = 1
        vm.adoptDuplicatedPack(pack("copy"), requestedBy: "u1", currentOwner: "u1")
        let merged = vm.mergingAdoptions(since: refreshStart, into: [pack("a"), pack("b")])
        #expect(merged.map(\.id) == ["copy", "a", "b"])
    }

    @Test("a refresh that already has the copy lists it once")
    @MainActor func refreshDedupesAdoption() {
        let vm = PacksViewModel()
        vm.adoptDuplicatedPack(pack("copy"), requestedBy: "u1", currentOwner: "u1")
        let merged = vm.mergingAdoptions(since: 0, into: [pack("copy"), pack("a")])
        #expect(merged.map(\.id) == ["copy", "a"])
    }

    @Test("a pack that stopped being public leaves Explore")
    @MainActor func removesPublicPack() {
        let vm = PacksViewModel()
        vm.publicPacks = [pack("x"), pack("y")]
        vm.removePublicPack("x")
        #expect(vm.publicPacks.map(\.id) == ["y"])
        vm.reset()
    }
}
