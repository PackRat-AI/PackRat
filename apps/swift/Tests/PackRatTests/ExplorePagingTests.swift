import Foundation
import Testing
@testable import PackRat

private func pack(_ id: String, name: String = "Pack", category: PackCategory = .hiking, deleted: Bool = false) -> Pack {
    Pack(id: id, userId: "other", name: name, description: nil, category: category,
         isPublic: true, image: nil, tags: nil, templateId: nil, deleted: deleted,
         isAIGenerated: nil, items: [], totalWeight: nil, baseWeight: nil,
         wornWeight: nil, consumableWeight: nil, createdAt: nil, updatedAt: nil)
}

/// Stands in for `GET /packs/explore`: filters by name and category, then
/// pages by limit and offset, recording every request.
private actor FakeExplore {
    let all: [Pack]
    private(set) var requests: [(query: PacksViewModel.ExploreQuery, limit: Int, offset: Int)] = []

    init(_ all: [Pack]) { self.all = all }

    func page(_ query: PacksViewModel.ExploreQuery, _ limit: Int, _ offset: Int) -> [Pack] {
        requests.append((query, limit, offset))
        let matching = all.filter {
            (query.search.isEmpty || $0.name.localizedCaseInsensitiveContains(query.search))
            && (query.category == nil || $0.category == query.category)
        }
        return Array(matching.dropFirst(offset).prefix(limit))
    }
}

/// Holds a request open until the test lets it finish.
private actor Gate {
    private var waiter: CheckedContinuation<Void, Never>?
    private var isOpen = false
    var isWaiting: Bool { waiter != nil }

    func wait() async {
        if isOpen { return }
        await withCheckedContinuation { waiter = $0 }
    }

    func open() {
        isOpen = true
        waiter?.resume()
        waiter = nil
    }
}

@Suite("Explore endpoint filters")
struct ExploreEndpointFilterTests {
    @Test("search and category travel as query items")
    func filtersInQuery() throws {
        let ep = PackService.exploreEndpoint(limit: 30, offset: 60, search: "  Trail  ", category: .waterSports)
        let items = try #require(ep.queryItems)
        let query = Dictionary(uniqueKeysWithValues: items.map { ($0.name, $0.value ?? "") })
        #expect(query == ["limit": "30", "offset": "60", "search": "Trail", "category": "water sports"])
    }

    @Test("a blank search is left off")
    func blankSearchOmitted() throws {
        let ep = PackService.exploreEndpoint(limit: 30, offset: 0, search: "   ", category: nil)
        let names = Set(try #require(ep.queryItems).map(\.name))
        #expect(names == ["limit", "offset"])
    }
}

@Suite("PacksViewModel Explore paging", .serialized)
@MainActor
struct ExplorePagingTests {
    private let pageSize = PacksViewModel.explorePageSize

    private func viewModel(_ server: FakeExplore) -> PacksViewModel {
        let vm = PacksViewModel()
        vm.fetchExplorePage = { query, limit, offset in await server.page(query, limit, offset) }
        return vm
    }

    @Test("pages through every public pack, not just the first page")
    func reachesEveryPack() async {
        let all = (0..<(pageSize * 2 + 5)).map { pack("p\($0)") }
        let server = FakeExplore(all)
        let vm = viewModel(server)
        defer { vm.reset() }

        await vm.loadPublicPacks()
        #expect(vm.publicPacks.count == pageSize)
        #expect(vm.hasMorePublic)

        await vm.loadMorePublicPacks()
        await vm.loadMorePublicPacks()
        #expect(vm.publicPacks.map(\.id) == all.map(\.id))
        #expect(!vm.hasMorePublic)

        await vm.loadMorePublicPacks()
        let offsets = await server.requests.map(\.offset)
        #expect(offsets == [0, pageSize, pageSize * 2])
    }

    @Test("search and category go to the server and reset paging")
    func filtersResetPaging() async {
        let all = (0..<(pageSize + 10)).map { pack("p\($0)", name: $0.isMultiple(of: 2) ? "Ridge \($0)" : "Lake \($0)") }
            + [pack("c1", name: "Ridge camp", category: .camping)]
        let server = FakeExplore(all)
        let vm = viewModel(server)
        defer { vm.reset() }

        await vm.loadPublicPacks()
        await vm.loadMorePublicPacks()

        vm.exploreQuery = .init(search: " ridge ", category: .camping)
        await vm.loadPublicPacks()
        #expect(vm.publicPacks.map(\.id) == ["c1"])
        #expect(!vm.hasMorePublic)
        #expect(vm.loadedExploreQuery == .init(search: "ridge", category: .camping))
        let last = await server.requests.last
        #expect(last?.offset == 0)
        #expect(last?.query == .init(search: "ridge", category: .camping))
    }

    @Test("a full page of tombstones still counts as a full page")
    func tombstonesDoNotEndPaging() async {
        let all = (0..<pageSize).map { pack("gone\($0)", deleted: true) } + [pack("live")]
        let vm = viewModel(FakeExplore(all))
        defer { vm.reset() }

        await vm.loadPublicPacks()
        #expect(vm.publicPacks.isEmpty)
        #expect(vm.hasMorePublic)
        await vm.loadMorePublicPacks()
        #expect(vm.publicPacks.map(\.id) == ["live"])
    }

    @Test("only the last rows ask for the next page")
    func loadMoreOnlyNearTheEnd() async {
        let all = (0..<(pageSize * 2)).map { pack("p\($0)") }
        let server = FakeExplore(all)
        let vm = viewModel(server)
        defer { vm.reset() }

        await vm.loadPublicPacks()
        await vm.loadMorePublicPacksIfNeeded(current: all[0])
        #expect(vm.publicPacks.count == pageSize)
        await vm.loadMorePublicPacksIfNeeded(current: all[pageSize - 1])
        #expect(vm.publicPacks.count == pageSize * 2)
    }

    @Test("a pack repeated on a later page is listed once")
    func dedupesAcrossPages() async {
        let vm = PacksViewModel()
        defer { vm.reset() }
        let size = pageSize
        vm.fetchExplorePage = { _, _, offset in
            offset == 0
                ? (0..<size).map { pack("p\($0)") }
                : [pack("p0"), pack("new")]
        }
        await vm.loadPublicPacks()
        await vm.loadMorePublicPacks()
        #expect(vm.publicPacks.count == pageSize + 1)
        #expect(vm.publicPacks.last?.id == "new")
    }

    @Test("a slow response for an old search does not replace the new one")
    func staleFirstPageDropped() async {
        let gate = Gate()
        let vm = PacksViewModel()
        defer { vm.reset() }
        vm.fetchExplorePage = { query, _, _ in
            if query.search == "old" {
                await gate.wait()
                return [pack("stale")]
            }
            return [pack("fresh")]
        }

        vm.exploreQuery = .init(search: "old")
        let slow = Task { await vm.loadPublicPacks() }
        while !(await gate.isWaiting) { await Task.yield() }

        vm.exploreQuery = .init(search: "new")
        await vm.loadPublicPacks()
        await gate.open()
        await slow.value

        #expect(vm.publicPacks.map(\.id) == ["fresh"])
        #expect(vm.loadedExploreQuery?.search == "new")
        #expect(!vm.isLoadingPublic)
    }

    @Test("a next page requested before the filter changed is dropped")
    func staleNextPageDropped() async {
        let gate = Gate()
        let vm = PacksViewModel()
        defer { vm.reset() }
        let size = pageSize
        vm.fetchExplorePage = { query, _, offset in
            if query.search.isEmpty && offset > 0 {
                await gate.wait()
                return [pack("stale-next")]
            }
            return query.search.isEmpty ? (0..<size).map { pack("p\($0)") } : [pack("match")]
        }

        await vm.loadPublicPacks()
        let slow = Task { await vm.loadMorePublicPacks() }
        while !(await gate.isWaiting) { await Task.yield() }
        #expect(vm.isLoadingMorePublic)

        vm.exploreQuery = .init(search: "match")
        await vm.loadPublicPacks()
        await gate.open()
        await slow.value

        #expect(vm.publicPacks.map(\.id) == ["match"])
        #expect(!vm.isLoadingMorePublic)
    }

    @Test("a second next-page request while one is running is ignored")
    func noConcurrentLoadMore() async {
        let gate = Gate()
        let vm = PacksViewModel()
        defer { vm.reset() }
        let size = pageSize
        vm.fetchExplorePage = { _, _, offset in
            if offset > 0 { await gate.wait() }
            return (0..<size).map { pack("o\(offset)-\($0)") }
        }

        await vm.loadPublicPacks()
        let first = Task { await vm.loadMorePublicPacks() }
        while !(await gate.isWaiting) { await Task.yield() }
        await vm.loadMorePublicPacks()
        await gate.open()
        await first.value

        #expect(vm.publicPacks.count == pageSize * 2)
    }

    @Test("removing a pack that stopped being public keeps paging intact")
    func removeKeepsPaging() async {
        let all = (0..<(pageSize + 3)).map { pack("p\($0)") }
        let server = FakeExplore(all)
        let vm = viewModel(server)
        defer { vm.reset() }

        await vm.loadPublicPacks()
        vm.removePublicPack("p0")
        await vm.loadMorePublicPacks()
        #expect(vm.publicPacks.count == pageSize + 2)
        #expect(!vm.publicPacks.contains { $0.id == "p0" })
    }
}
