import SwiftUI

/// Catalog search as the first step of adding gear by hand: pick a product to
/// fill the details in, or keep the typed name with **Add it manually**.
/// Used by Gear Inventory's Add and the Shopping List's Add.
struct CatalogSearchPicker: View {
    var prompt = "Search tents, packs, sleeping bags…"
    var manualTitle = "Add it manually"
    /// Marks products the caller already has (owned, or on the list).
    var badge: (CatalogItem) -> String? = { _ in nil }
    let onPick: (CatalogItem) -> Void
    let onManual: (String) -> Void

    @Environment(\.weightUnit) private var weightUnit
    @State private var query = ""
    @State private var results: [CatalogItem] = []
    @State private var isLoading = false
    @State private var error: String?
    @State private var page = 1
    @State private var hasMore = false
    @State private var isLoadingMore = false
    /// Bumped per load, so a superseded load never clears the newer one's spinner.
    @State private var loadToken = 0
    @State private var categories: [String] = []
    @State private var category: String?
    private let pageSize = 30

    private let service: any CatalogBrowsing = CatalogService.shared

    var body: some View {
        List {
            // First, so it stays in reach however long the results run.
            Section {
                Button {
                    onManual(query.trimmingCharacters(in: .whitespacesAndNewlines))
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "square.and.pencil")
                            .font(.title3)
                            .foregroundStyle(.tint)
                            .frame(width: 44, height: 44)
                            .background(.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(manualTitle).font(.body.weight(.medium))
                            if !query.isEmpty {
                                Text("“\(query)”").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            }
                        }
                        Spacer()
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("catalog_picker_manual")
            }

            if !categories.isEmpty {
                Section {
                    CatalogCategoryChips(categories: categories, selected: category) { category = $0 }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .accessibilityIdentifier("catalog_picker_categories")
                }
            }

            if let error, results.isEmpty {
                Section { InlineErrorView(message: error) }
            }
            if !results.isEmpty {
                Section(category?.catalogCategoryDisplayName ?? "All") {
                    ForEach(results) { item in
                        Button { onPick(item) } label: { row(item) }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("catalog_picker_row_\(item.id)")
                            .onAppear {
                                if item.id == results.last?.id { Task { await loadMore() } }
                            }
                    }
                    if isLoadingMore {
                        HStack {
                            Spacer()
                            ProgressView()
                            Spacer()
                        }
                    }
                }
            } else if isLoading {
                // Kept out of the list rows: a List recycles its cells and a
                // recycled ProgressView draws nothing. See the overlay below.
            } else if !query.isEmpty {
                Section {
                    Text("Nothing in the catalog matched “\(query)”.")
                        .foregroundStyle(.secondary)
                }
            } else if category != nil {
                Section {
                    Text("Nothing in this category yet.")
                        .foregroundStyle(.secondary)
                }
            }
        }
        #if os(iOS)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: prompt)
        #else
        .sheetSearchField(text: $query, prompt: prompt)
        #endif
        .overlay {
            if isLoading && results.isEmpty {
                ProgressView()
                    .controlSize(.large)
                    .accessibilityIdentifier("catalog_picker_loading")
            }
        }
        .autocorrectionDisabled()
        .task(id: SearchKey(query: query, category: category)) { await search() }
        .task { categories = (try? await service.categories(limit: 20)) ?? [] }
    }

    private func row(_ item: CatalogItem) -> some View {
        HStack(spacing: 12) {
            RemoteImage(url: item.primaryImage, contentMode: .fill, cornerRadius: 8) {
                CatalogArtwork(item: item)
            }
            .frame(width: 44, height: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.displayName).font(.body.weight(.medium)).lineLimit(2)
                Text([item.displayBrand, item.displayWeight(in: weightUnit).isEmpty ? nil : item.displayWeight(in: weightUnit)]
                    .compactMap { $0 }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            if let badge = badge(item) {
                Text(badge)
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(.tint.opacity(0.12), in: Capsule())
                    .foregroundStyle(.tint)
            }
        }
        .contentShape(Rectangle())
    }

    private var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func fetch(page: Int) async throws -> [CatalogItem] {
        let trimmed = trimmedQuery
        // Meaning-based search has no category filter, so a chosen category browses instead.
        if trimmed.isEmpty || category != nil {
            return try await service.browse(
                query: trimmed.isEmpty ? nil : trimmed, category: category, page: page, limit: pageSize)
        }
        return try await service.search(query: trimmed, page: page, limit: pageSize)
    }

    private func search() async {
        let trimmed = trimmedQuery
        // Drop the previous results at once so they never pass for the new ones.
        results = []
        hasMore = false
        error = nil
        loadToken += 1
        let token = loadToken
        isLoading = true
        if !trimmed.isEmpty {
            do { try await Task.sleep(for: .milliseconds(300)) } catch { return }
        }
        defer { if token == loadToken { isLoading = false } }
        do {
            let found = try await fetch(page: 1)
            guard !Task.isCancelled else { return }
            results = found
            page = 1
            hasMore = found.count >= pageSize
            error = nil
        } catch {
            guard !Task.isCancelled else { return }
            results = []
            hasMore = false
            // Typing a name and adding it by hand still works without the catalog.
            self.error = trimmed.isEmpty ? nil : error.localizedDescription
        }
    }

    /// The next page, when the last row scrolls into view.
    private func loadMore() async {
        guard hasMore, !isLoading, !isLoadingMore else { return }
        isLoadingMore = true
        defer { isLoadingMore = false }
        let requested = SearchKey(query: query, category: category)
        do {
            let next = try await fetch(page: page + 1)
            guard requested == SearchKey(query: query, category: category) else { return }
            let known = Set(results.map(\.id))
            results += next.filter { !known.contains($0.id) }
            page += 1
            hasMore = next.count >= pageSize
        } catch {
            hasMore = false
        }
    }
}

private struct SearchKey: Equatable {
    let query: String
    let category: String?
}
