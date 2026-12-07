import Foundation
import Testing
@testable import PackRat

@Suite("DeepLink.parse")
struct DeepLinkTests {
    @Test("routes packrat:// host=home and bare scheme to .home")
    func homeLink() {
        #expect(DeepLink.parse(URL(string: "packrat://")!) == .home)
        #expect(DeepLink.parse(URL(string: "packrat://home")!) == .home)
    }

    @Test("routes packrat://pack/<id> to .pack(id)")
    func packLink() {
        #expect(DeepLink.parse(URL(string: "packrat://pack/abc-123")!) == .pack(id: "abc-123"))
    }

    @Test("routes packrat://trip/<id> to .trip(id)")
    func tripLink() {
        #expect(DeepLink.parse(URL(string: "packrat://trip/42")!) == .trip(id: "42"))
    }

    @Test("routes packrat://feed and packrat://weather to their constants")
    func staticTabLinks() {
        #expect(DeepLink.parse(URL(string: "packrat://feed")!) == .feed)
        #expect(DeepLink.parse(URL(string: "packrat://weather")!) == .weather)
    }

    @Test("routes packrat://post/<id> to .post(id)")
    func postLink() {
        #expect(DeepLink.parse(URL(string: "packrat://post/42")!) == .post(id: 42))
        let bad = URL(string: "packrat://post/abc")!
        #expect(DeepLink.parse(bad) == .unknown(bad))
    }

    @Test("routes packratai.com/p/<publicId> share links to .sharedPost")
    func sharedPostLink() {
        let id = "036ebe2f-fac2-4615-b7fa-6cb26897df23"
        #expect(DeepLink.parse(URL(string: "https://packratai.com/p/\(id)")!) == .sharedPost(publicId: id))
        #expect(DeepLink.parse(URL(string: "https://www.packratai.com/p/\(id)")!) == .sharedPost(publicId: id))
        #expect(DeepLink.parse(URL(string: "packrat://p/\(id)")!) == .sharedPost(publicId: id))
    }

    @Test("routes packratai.com/packs/<id> share links to .pack")
    func sharedPackLink() {
        let id = "d0b6c7a2-1f3e-4a5b-9c8d-7e6f5a4b3c2d"
        #expect(DeepLink.parse(URL(string: "https://packratai.com/packs/\(id)")!) == .pack(id: id))
        #expect(DeepLink.parse(URL(string: "https://www.packratai.com/packs/\(id)")!) == .pack(id: id))
        let bare = URL(string: "https://packratai.com/packs")!
        #expect(DeepLink.parse(bare) == .unknown(bare))
    }

    @Test("ignores other web links")
    func otherWebLinks() {
        let elsewhere = URL(string: "https://example.com/p/abc")!
        #expect(DeepLink.parse(elsewhere) == .unknown(elsewhere))
        let otherPath = URL(string: "https://packratai.com/guides/abc")!
        #expect(DeepLink.parse(otherPath) == .unknown(otherPath))
    }

    @Test("treats packrat://pack with no id as unknown")
    func packMissingIdIsUnknown() {
        let url = URL(string: "packrat://pack")!
        #expect(DeepLink.parse(url) == .unknown(url))
    }

    @Test("treats unknown hosts as .unknown")
    func unknownHost() {
        let url = URL(string: "packrat://something-new")!
        #expect(DeepLink.parse(url) == .unknown(url))
    }

    @Test("ignores non-packrat schemes (returns .unknown)")
    func wrongScheme() {
        let url = URL(string: "https://packrat.app/pack/abc")!
        #expect(DeepLink.parse(url) == .unknown(url))
    }

    @Test("ignores the legacy reverse-DNS OAuth-callback scheme")
    func oauthScheme() {
        // com.andrewbierman.packrat:// stays for Google Sign-In flows; DeepLink.parse
        // doesn't touch it — that's not its job.
        let url = URL(string: "com.andrewbierman.packrat://oauth-callback")!
        #expect(DeepLink.parse(url) == .unknown(url))
    }

    @MainActor
    @Test("applies parsed links to native navigation state")
    func appliesLinksToNavigationState() {
        let state = AppState()
        state.packsVM.packs = [
            Pack(id: "pack-1", userId: "u1", name: "Mine", description: nil, category: .hiking,
                 isPublic: false, image: nil, tags: nil, templateId: nil, deleted: false,
                 isAIGenerated: nil, items: [], totalWeight: nil, baseWeight: nil,
                 wornWeight: nil, consumableWeight: nil, createdAt: nil, updatedAt: nil),
        ]

        #expect(state.apply(.pack(id: "pack-1")))
        #expect(state.navItem == .packs)
        #expect(state.selectedPackId == "pack-1")
        #expect(state.pendingPackLink == nil)

        // Someone else's shared pack has no row to select; it opens over the screen.
        #expect(state.apply(.pack(id: "shared-pack")))
        #expect(state.selectedPackId == "pack-1")
        #expect(state.pendingPackLink == "shared-pack")

        #expect(state.apply(.trip(id: "trip-1")))
        #expect(state.navItem == .trips)
        #expect(state.selectedTripId == "trip-1")

        #expect(state.apply(.weather))
        #expect(state.navItem == .weather)

        let unknown = URL(string: "packrat://unknown")!
        #expect(!state.apply(.unknown(unknown)))
        #expect(state.navItem == .weather)
    }
}
