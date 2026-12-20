import SwiftData
import SwiftUI

// MARK: - Service

final class SeasonSuggestionsService: Sendable {
    static let shared = SeasonSuggestionsService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    func getSuggestions(location: String, date: String) async throws -> SeasonSuggestionsResponse {
        if VisualSampleData.isEnabled {
            return VisualSampleData.seasonSuggestions(location: location)
        }

        let endpoint = Endpoint(
            .post,
            "/api/season-suggestions/",
            body: ["location": location, "date": date]
        )
        return try await api.send(endpoint)
    }
}

// MARK: - ViewModel

@Observable
@MainActor
final class SeasonSuggestionsViewModel {
    var suggestions: [SeasonSuggestion] = []
    var location = ""
    var detectedSeason: String?
    var detectedLocation: String?
    var isLoading = false
    var error: String?
    var hasLoaded = false

    private let service = SeasonSuggestionsService.shared

    func load() async {
        guard !location.isEmpty else { return }
        isLoading = true
        error = nil
        defer { isLoading = false }
        do {
            let formatter = ISO8601DateFormatter()
            let dateStr = formatter.string(from: Date())
            let response = try await service.getSuggestions(location: location, date: dateStr)
            suggestions = response.suggestions
            detectedSeason = response.season
            detectedLocation = response.location
            hasLoaded = true
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Suggestion name → the pack made from it, so the suggestion shows View Pack
    /// instead of offering to create a duplicate for the rest of the session.
    var createdPackIds: [String: String] = [:]
    var creatingSuggestion: String?
    var createError: String?

    func createPack(from suggestion: SeasonSuggestion, packsVM: PacksViewModel, context: ModelContext) async {
        createError = nil
        creatingSuggestion = suggestion.name
        defer { creatingSuggestion = nil }
        do {
            let pack = try await packsVM.createPack(fromSuggestion: suggestion, context: context)
            createdPackIds[suggestion.name] = pack.id
        } catch {
            createError = error.localizedDescription
        }
    }

    func startNewSearch() {
        hasLoaded = false
        suggestions = []
        createdPackIds = [:]
        createError = nil
    }
}

// MARK: - View

/// Pushed onto Home's navigation stack: results drill into a suggestion's own
/// screen, and Apple's guidance keeps navigation out of sheets.
struct SeasonSuggestionsView: View {
    @State private var viewModel = SeasonSuggestionsViewModel()
    @State private var destinationQuery = ""
    @State private var completer = DestinationCompleter()
    @State private var locator = CurrentPlaceLocator()
    @State private var isLocating = false
    @State private var showingLocationDenied = false
    @State private var showingLocationUnavailable = false
    @Environment(AuthManager.self) private var authManager

    var body: some View {
        Group {
            if !authManager.isAuthenticated {
                GuestLimitedView(
                    "Sign In for Season Suggestions",
                    subtitle: "Find out what to pack for the time of year you are heading out. Building packs by hand works without an account.",
                    systemImage: "leaf"
                )
            } else if viewModel.isLoading {
                ProgressView("Getting suggestions…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if viewModel.hasLoaded && viewModel.suggestions.isEmpty {
                EmptyStateView(
                    "No Suggestions",
                    subtitle: "No seasonal suggestions were found for this destination. Try a nearby park or region.",
                    systemImage: "leaf"
                )
            } else if viewModel.hasLoaded {
                suggestionsList
            } else {
                locationForm
            }
        }
        .navigationTitle("Season Suggestions")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.large)
        #endif
        .toolbar {
            if viewModel.hasLoaded {
                ToolbarItem(placement: .primaryAction) {
                    Button("New Search") { viewModel.startNewSearch() }
                        .accessibilityIdentifier("season_suggestions_new_search")
                }
            }
        }
    }

    /// The destination search: the user's current location first, then place
    /// matches as they type. Return searches for exactly what was typed.
    private var locationForm: some View {
        List {
            Section {
                currentLocationRow
            } footer: {
                if destinationQuery.trimmingCharacters(in: .whitespaces).isEmpty {
                    Text("Search for a trail, park, city or region.")
                }
            }

            if let error = viewModel.error {
                Section {
                    InlineErrorView(message: error)
                }
            }

            if !completer.results.isEmpty {
                Section {
                    ForEach(Array(completer.results.enumerated()), id: \.element.id) { index, place in
                        Button {
                            choose(place.destination)
                        } label: {
                            DestinationRow(
                                title: place.title,
                                subtitle: place.subtitle,
                                systemImage: "mappin.circle.fill"
                            )
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("season_suggestions_place_\(index)")
                    }
                }
            } else if completer.isSearching {
                Section {
                    HStack { Spacer(); ProgressView().inlineSpinnerSize(); Spacer() }
                }
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .searchable(
            text: $destinationQuery,
            placement: .navigationBarDrawer(displayMode: .always),
            prompt: "Where are you going?"
        )
        .onSubmit(of: .search) { choose(destinationQuery) }
        #else
        .macReadableList()
        .sheetSearchField(text: $destinationQuery, prompt: "Where are you going?", onSubmit: {
            choose(destinationQuery)
        })
        #endif
        .onChange(of: destinationQuery) { _, query in completer.update(query) }
        .accessibilityIdentifier("season_suggestions_search")
        .alert("Location Is Off", isPresented: $showingLocationDenied) {
            Button("Open Settings") { PermissionSettings.open() }
            Button("Not Now", role: .cancel) {}
        } message: {
            Text("Turn on location for PackRat in Settings to get suggestions for where you are.")
        }
        .alert("Can\u{2019}t Find Your Location", isPresented: $showingLocationUnavailable) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Search for a place instead.")
        }
    }

    private var currentLocationRow: some View {
        Button {
            useCurrentLocation()
        } label: {
            HStack {
                DestinationRow(
                    title: "Current Location",
                    subtitle: isLocating ? "Finding your location\u{2026}" : nil,
                    systemImage: "location.circle.fill"
                )
                if isLocating {
                    ProgressView().inlineSpinnerSize()
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(isLocating)
        .accessibilityIdentifier("season_suggestions_current_location")
    }

    private func choose(_ destination: String) {
        let trimmed = destination.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        viewModel.location = trimmed
        UserAction.start { await viewModel.load() }
    }

    private func useCurrentLocation() {
        isLocating = true
        Task {
            defer { isLocating = false }
            do {
                choose(try await locator.currentPlaceName())
            } catch CurrentPlaceLocator.Failure.denied {
                showingLocationDenied = true
            } catch is CancellationError {
                return
            } catch {
                showingLocationUnavailable = true
            }
        }
    }

    private var suggestionsTitle: String {
        "\(viewModel.suggestions.count) pack suggestion\(viewModel.suggestions.count == 1 ? "" : "s")"
    }

    private var suggestionsList: some View {
        List {
            if let season = viewModel.detectedSeason, let location = viewModel.detectedLocation {
                Section {
                    SeasonSummaryHeader(season: season, location: location)
                }
            }
            Section(suggestionsTitle) {
                ForEach(viewModel.suggestions) { suggestion in
                    NavigationLink {
                        SeasonSuggestionDetailView(
                            suggestion: suggestion,
                            season: viewModel.detectedSeason,
                            location: viewModel.detectedLocation,
                            viewModel: viewModel
                        )
                    } label: {
                        SeasonSuggestionRow(
                            suggestion: suggestion,
                            isCreated: viewModel.createdPackIds[suggestion.name] != nil
                        )
                    }
                    .accessibilityIdentifier("season_suggestion_row")
                }
            }
        }
        .accessibilityIdentifier("season_suggestions_results")
        #if os(iOS)
        .listStyle(.insetGrouped)
        #else
        .macReadableList()
        #endif
    }
}

// MARK: - Destination row

/// One row of the destination search: a place, or the user's current location.
private struct DestinationRow: View {
    let title: String
    let subtitle: String?
    let systemImage: String

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: systemImage)
                .font(.title2)
                .symbolRenderingMode(.palette)
                .foregroundStyle(.white, Color.accentColor)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
        // Plain buttons only hit-test their glyphs; make the whole row tappable.
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Season header

private struct SeasonSummaryHeader: View {
    let season: String
    let location: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: SeasonStyle.symbol(season))
                .font(.title)
                .foregroundStyle(SeasonStyle.color(season))
                .frame(width: 44, height: 44)
                .background(SeasonStyle.color(season).opacity(0.12), in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(season.capitalized)
                    .font(.headline)
                Text(location)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

private enum SeasonStyle {
    static func symbol(_ season: String) -> String {
        switch season.lowercased() {
        case "spring": return "leaf.fill"
        case "summer": return "sun.max.fill"
        case "fall", "autumn": return "wind"
        case "winter": return "snowflake"
        default: return "calendar"
        }
    }

    static func color(_ season: String) -> Color {
        switch season.lowercased() {
        case "spring": return .green
        case "summer": return .yellow
        case "fall", "autumn": return .orange
        case "winter": return .blue
        default: return .accentColor
        }
    }
}

// MARK: - Row

/// One suggestion in the results. Summary only — the items live on the
/// suggestion's own screen, reached through the row's disclosure chevron.
private struct SeasonSuggestionRow: View {
    let suggestion: SeasonSuggestion
    let isCreated: Bool

    var body: some View {
        #if os(macOS)
        // A Mac list draws no disclosure indicator for a NavigationLink.
        HStack(spacing: 12) {
            summary
            Spacer(minLength: 0)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
                .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        #else
        summary
        #endif
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(suggestion.name)
                    .font(.body.weight(.semibold))
                    .lineLimit(2)
                if isCreated {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.subheadline)
                        .foregroundStyle(.green)
                        .accessibilityLabel("Pack created")
                }
            }
            if let description = suggestion.description, !description.isEmpty {
                Text(description)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            HStack(spacing: 6) {
                if let category = suggestion.category, !category.isEmpty {
                    Text(category.capitalized)
                        .foregroundStyle(.tint)
                }
                if let category = suggestion.category, !category.isEmpty, itemCount > 0 {
                    Text("·").foregroundStyle(.tertiary)
                }
                if itemCount > 0 {
                    Text("\(itemCount) item\(itemCount == 1 ? "" : "s")")
                        .foregroundStyle(.secondary)
                }
            }
            .font(.caption)
        }
        .padding(.vertical, 4)
    }

    private var itemCount: Int { suggestion.items?.count ?? 0 }
}

// MARK: - Detail

/// A single suggestion on its own screen: everything it contains, and the one
/// decision the user makes here — turn it into a pack.
struct SeasonSuggestionDetailView: View {
    let suggestion: SeasonSuggestion
    let season: String?
    let location: String?
    @Bindable var viewModel: SeasonSuggestionsViewModel

    @Environment(AppState.self) private var appState
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.weightUnit) private var weightUnit
    @State private var showingPack = false

    private var items: [SeasonSuggestionItem] { suggestion.items ?? [] }
    private var createdPackId: String? { viewModel.createdPackIds[suggestion.name] }
    private var isCreating: Bool { viewModel.creatingSuggestion == suggestion.name }

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    if let description = suggestion.description, !description.isEmpty {
                        Text(description)
                            .font(.body)
                    }
                    HStack(spacing: 8) {
                        if let category = suggestion.category, !category.isEmpty {
                            Label(category.capitalized, systemImage: "tag")
                                .foregroundStyle(.tint)
                        }
                        if let season, let location {
                            Label("\(season.capitalized) · \(location)", systemImage: SeasonStyle.symbol(season))
                                .foregroundStyle(.secondary)
                        }
                    }
                    .font(.caption)
                }
                .padding(.vertical, 4)
            }

            if let createError = viewModel.createError {
                Section { InlineErrorView(message: createError) }
            }

            Section {
                ForEach(items) { item in
                    SuggestionItemRow(item: item, weightUnit: weightUnit, ownerId: authManager.currentUser?.id)
                }
            } header: {
                Text("\(items.count) item\(items.count == 1 ? "" : "s")")
            } footer: {
                if totalGrams > 0 {
                    Text("Total weight \(weightUnit.display(grams: totalGrams))")
                        .accessibilityIdentifier("season_suggestion_total_weight")
                }
            }
        }
        #if os(iOS)
        .listStyle(.insetGrouped)
        .navigationBarTitleDisplayMode(.large)
        #else
        .macReadableList()
        #endif
        .navigationTitle(suggestion.name)
        .accessibilityIdentifier("season_suggestion_detail")
        .safeAreaInset(edge: .bottom) { actionBar }
        // The new pack stacks on top of the suggestion, so Back returns here.
        .navigationDestination(isPresented: $showingPack) {
            if let createdPackId,
               let pack = appState.packsVM.packs.first(where: { $0.id == createdPackId }) {
                PackDetailView(pack: pack, viewModel: appState.packsVM)
            }
        }
    }

    /// Pinned under the list so the decision stays in reach however long the
    /// item list is.
    private var actionBar: some View {
        Group {
            if createdPackId != nil {
                Button {
                    showingPack = true
                } label: {
                    Label("View Pack", systemImage: "checkmark.circle.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("season_suggestion_view_pack")
            } else {
                Button {
                    UserAction.start {
                        await viewModel.createPack(from: suggestion, packsVM: appState.packsVM, context: modelContext)
                    }
                } label: {
                    HStack(spacing: 6) {
                        if isCreating {
                            ProgressView().controlSize(.small).tint(.white)
                        } else {
                            Image(systemName: "plus")
                        }
                        Text(isCreating ? "Creating Pack…" : "Create Pack")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                // Stays full colour while it works: a disabled prominent
                // button greys out to near-invisible on the bar.
                .allowsHitTesting(viewModel.creatingSuggestion == nil)
                .accessibilityIdentifier("season_suggestion_create_pack")
            }
        }
        .controlSize(.large)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        #if os(macOS)
        .readableWidth(760)
        #endif
        .background(.bar)
    }

    /// Sum in grams so mixed units add up; an unknown unit is left out rather
    /// than guessed.
    private var totalGrams: Double {
        items.reduce(0) { sum, item in
            guard let weight = item.weight, weight > 0,
                  let raw = item.weightUnit,
                  let source = WeightUnit(apiValue: raw),
                  let unit = AppWeightUnit(rawValue: source.rawValue)
            else { return sum }
            return sum + weight * unit.gramsPerUnit * Double(max(item.quantity ?? 1, 1))
        }
    }
}

private struct SuggestionItemRow: View {
    let item: SeasonSuggestionItem
    let weightUnit: AppWeightUnit
    let ownerId: String?

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            SuggestionItemThumbnail(url: imageURL)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(item.name)
                        .font(.body)
                    if let quantity = item.quantity, quantity > 1 {
                        Text("×\(quantity)")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                if let detail = item.notes ?? item.description, !detail.isEmpty {
                    Text(detail)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                if !item.displayWeight.isEmpty {
                    Text(item.displayWeight(in: weightUnit))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                if item.worn == true {
                    Text("Worn")
                        .font(.caption)
                        .foregroundStyle(.orange)
                }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    /// Catalog photos arrive as full URLs; a photo the user took is an object
    /// key stored under their id, the same way pack items resolve on Android.
    private var imageURL: URL? {
        guard let image = item.image, !image.isEmpty else { return nil }
        if image.hasPrefix("http") || item.catalogItemId != nil {
            return URL(string: image)
        }
        guard let ownerId else { return nil }
        return APIClient.resolvedImageURL("\(ownerId)-\(image)")
    }
}

private struct SuggestionItemThumbnail: View {
    let url: URL?
    private let size: CGFloat = 44

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
        Group {
            if let url {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        placeholder
                    }
                }
            } else {
                placeholder
            }
        }
        .frame(width: size, height: size)
        .clipShape(shape)
        .accessibilityHidden(true)
    }

    private var placeholder: some View {
        ZStack {
            Color.secondary.opacity(0.12)
            Image(systemName: "photo")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
    }
}
