import Foundation
import Observation

@Observable
final class CatalogViewModel {
    var items: [CatalogItem] = []
    var searchText = ""
    var isLoading = false
    /// Paging state, kept separate from `isLoading` so the footer spinner can be
    /// shown for a page fetch without the whole list being replaced by the
    /// full-screen "Searching gear…" state.
    var isLoadingMore = false
    var error: String?
    var hasSearched = false
    var currentPage = 1
    /// False once a page comes back short, so scrolling to the bottom stops
    /// asking for pages the server has already run out of.
    var hasMore = true
    /// Category facets for the filter strip, most-stocked first.
    var categories: [String] = []
    var selectedCategory: String?

    /// One page as requested from `CatalogService.search`. Anything shorter than
    /// this means the server has no more rows to give.
    private static let pageSize = 20

    private let service: any CatalogBrowsing
    private var searchTask: Task<Void, Never>?
    private var initialLoad: Task<Void, Never>?
    /// The pending search or category reload, so tests can await it.
    var searchTaskForTesting: Task<Void, Never>? { searchTask }

    init(service: any CatalogBrowsing = CatalogService.shared) {
        self.service = service
    }

    /// Fills the screen with the browse list the first time it opens, so the
    /// catalog shows gear before anything is typed, as Android does.
    ///
    /// The first page loads in a task this model owns rather than in the
    /// caller's. Opening Catalog on the Mac rebuilds the view as the split view
    /// settles, which cancels the view's `.task`; a first load tied to that task
    /// dropped its results and left the screen on the search prompt.
    func loadIfNeeded() async {
        guard !hasSearched, items.isEmpty else { return }
        if initialLoad == nil {
            let load = Task { await search(reset: true) }
            initialLoad = load
            searchTask = load
        }
        let load = initialLoad
        await loadCategories()
        await load?.value
        // A failed or superseded first load tries again on the next open.
        if !hasSearched { initialLoad = nil }
    }

    func selectCategory(_ category: String?) {
        // Take over `searchTask` so a pending search can't land after the
        // category change and overwrite its results.
        searchTask?.cancel()
        selectedCategory = category
        searchTask = Task { await search(reset: true) }
    }

    private func loadCategories() async {
        guard categories.isEmpty, !VisualSampleData.isScreenshotCapture else { return }
        categories = (try? await service.categories(limit: 20)) ?? []
    }

    func onSearchTextChanged() {
        searchTask?.cancel()
        guard searchText.count >= 2 else {
            // Clearing the field goes back to the browse list.
            if searchText.isEmpty {
                searchTask = Task { await search(reset: true) }
            }
            return
        }
        searchTask = Task {
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            await search(reset: true)
        }
    }

    func search(reset: Bool = false) async {
        if VisualSampleData.isEnabled || VisualSampleData.isUITestFixturesEnabled {
            if reset { currentPage = 1; hasMore = false }
            isLoading = false
            error = nil
            items = VisualSampleData.catalogItems(matching: searchText)
            hasSearched = true
            return
        }
        if VisualSampleData.isScreenshotCapture && !VisualSampleData.isEnabled {
            if reset { currentPage = 1; hasMore = false }
            isLoading = false
            error = nil
            items = []
            hasSearched = !searchText.isEmpty
            return
        }

        if reset {
            currentPage = 1
            hasMore = true
        }
        // A page fetch shows the list footer; a fresh search replaces the list.
        // Sharing one flag made the second page blank the results.
        if reset { isLoading = true } else { isLoadingMore = true }
        error = nil
        defer {
            isLoading = false
            isLoadingMore = false
        }
        do {
            // An empty query browses newest-first; a query is a meaning-based
            // search across every category, both as Android does.
            let results = searchText.isEmpty
                ? try await service.browse(
                    query: nil, category: selectedCategory, sort: .newest,
                    page: currentPage, limit: Self.pageSize
                )
                : try await service.search(query: searchText, page: currentPage, limit: Self.pageSize)
            // A superseded search or category change must not commit.
            guard !Task.isCancelled else {
                if !reset { currentPage -= 1 }
                return
            }
            if reset {
                items = results
            } else {
                items.append(contentsOf: results)
            }
            // A short page is the last page. Without this the footer spinner
            // stays visible forever and every bounce at the bottom refetches.
            hasMore = results.count >= Self.pageSize
            hasSearched = true
        } catch {
            // A failed page keeps the list and gives its page number back so
            // scrolling retries it; only a failed first page owns the screen.
            if !reset { currentPage -= 1 }
            // A superseded or cancelled request is not a failure to show.
            if Task.isCancelled || error is CancellationError
                || (error as? URLError)?.code == .cancelled { return }
            if reset { self.error = error.localizedDescription }
        }
    }

    func loadMore() async {
        guard !VisualSampleData.isScreenshotCapture else { return }
        guard !isLoading, !isLoadingMore, hasMore else { return }
        currentPage += 1
        await search(reset: false)
    }
}
