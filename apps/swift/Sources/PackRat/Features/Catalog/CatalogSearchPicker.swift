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

    private let service: any CatalogBrowsing = CatalogService.shared

    var body: some View {
        List {
            if let error, results.isEmpty {
                Section { InlineErrorView(message: error) }
            }
            if !results.isEmpty {
                Section(query.isEmpty ? "Popular Gear" : "Results") {
                    ForEach(results) { item in
                        Button { onPick(item) } label: { row(item) }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("catalog_picker_row_\(item.id)")
                    }
                }
            } else if isLoading {
                Section {
                    HStack {
                        Spacer()
                        ProgressView()
                        Spacer()
                    }
                }
            } else if !query.isEmpty {
                Section {
                    Text("Nothing in the catalog matched “\(query)”.")
                        .foregroundStyle(.secondary)
                }
            }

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
        }
        #if os(iOS)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: prompt)
        #else
        .sheetSearchField(text: $query, prompt: prompt)
        #endif
        .autocorrectionDisabled()
        .task(id: query) { await search() }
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

    private func search() async {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            do { try await Task.sleep(for: .milliseconds(300)) } catch { return }
        }
        isLoading = true
        defer { isLoading = false }
        do {
            let found = trimmed.isEmpty
                ? try await service.browse(query: nil, category: nil, page: 1, limit: 20)
                : try await service.search(query: trimmed, page: 1, limit: 25)
            guard !Task.isCancelled else { return }
            results = found
            error = nil
        } catch {
            guard !Task.isCancelled else { return }
            results = []
            // Typing a name and adding it by hand still works without the catalog.
            self.error = trimmed.isEmpty ? nil : error.localizedDescription
        }
    }
}
