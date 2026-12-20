import SwiftUI

/// Find Missing Gear, trip first. From a pack it opens on a choice: enter the
/// trip's details, or tap an upcoming trip to check against it straight away.
/// From a trip it opens on the results, since the trip already says everything
/// the check needs. Results are pushed, so Back or Edit returns to the trip
/// step with everything as it was.
struct GapAnalysisSheet: View {
    /// Nil when opened from a trip with no pack linked.
    let packId: String?
    let packsViewModel: PacksViewModel
    /// Supplies the upcoming trips to pick from. Nil skips straight to the details form.
    let tripsViewModel: TripsViewModel?
    /// Set when opened from a trip: the check runs against it at once.
    var trip: Trip?
    /// Called once items are added, so the screen underneath can confirm and offer Undo.
    var onAdded: ((GapAddition) -> Void)?

    private enum Route: Hashable { case details, results }

    private enum Phase {
        case idle, loading, failed, loaded(GapAnalysisResult)
    }

    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    /// True while a linked pack outside the loaded list is fetched by id.
    @State private var isLookingUpPack = false
    @State private var path: [Route] = []
    @State private var context: GapTripContext
    @State private var plannedTrip: Trip?
    @State private var phase: Phase = .idle
    @State private var runTask: Task<Void, Never>?
    @State private var showingPlaceSearch = false

    /// Catalog matches per suggestion, best first. Absent while loading.
    @State private var matches: [String: [CatalogItem]] = [:]
    /// The match chosen per suggestion when the user swapped away from the first.
    @State private var chosen: [String: CatalogItem] = [:]
    @State private var selected: Set<String> = []
    @State private var infoGap: GapSuggestion?
    @State private var swapGap: GapSuggestion?
    @State private var isAdding = false
    @State private var addError: String?
    /// Items already added by an earlier, partly failed attempt.
    @State private var addedSoFar: [String] = []

    init(
        packId: String?,
        packsViewModel: PacksViewModel,
        tripsViewModel: TripsViewModel?,
        trip: Trip? = nil,
        onAdded: ((GapAddition) -> Void)? = nil
    ) {
        self.packId = packId
        self.packsViewModel = packsViewModel
        self.tripsViewModel = tripsViewModel
        self.trip = trip
        self.onAdded = onAdded
        let pack = packId.flatMap(packsViewModel.pack(withId:))
        let base = GapTripContext(pack: pack)
        _context = State(initialValue: trip.map(base.applying) ?? base)
        _plannedTrip = State(initialValue: trip)
    }

    private var pack: Pack? {
        packId.flatMap(packsViewModel.pack(withId:))
    }

    private var hasItems: Bool { !(pack?.items ?? []).filter { !$0.deleted }.isEmpty }

    private var upcomingTrips: [Trip] { tripsViewModel?.upcomingTrips ?? [] }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if pack == nil, isLookingUpPack {
                    ProgressView()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if pack == nil {
                    emptyState(
                        title: "This Trip Has No Pack Yet",
                        symbol: "backpack",
                        body: "Link a pack to the trip, then come back to see what's missing.",
                        id: "gap_no_pack_state"
                    )
                } else if !hasItems {
                    emptyState(
                        title: "This Pack Has No Gear Yet",
                        symbol: "backpack",
                        body: "Add a few items to the pack, then come back to see what's missing.",
                        id: "gap_empty_pack_state"
                    )
                } else if trip != nil {
                    // Opened from a trip: the results are the whole sheet.
                    results
                } else if upcomingTrips.isEmpty {
                    detailsForm
                } else {
                    tripChooser
                }
            }
            .navigationTitle("Find Missing Gear")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar { closeButton }
            .navigationDestination(for: Route.self) { route in
                Group {
                    switch route {
                    case .details: detailsForm
                    case .results: results
                    }
                }
                .toolbar { closeButton }
            }
        }
        .formSheetSize(minWidth: 540, minHeight: 620)
        .sheet(isPresented: $showingPlaceSearch) {
            LocationSearchView { place in context.destination = place.name }
        }
        .sheet(item: $infoGap) { gap in
            GapInfoSheet(gap: gap)
        }
        .sheet(item: $swapGap) { gap in
            GapSwapSheet(
                suggestion: gap.suggestion,
                matches: matches[gap.id] ?? [],
                chosenId: match(for: gap)?.id
            ) { item in
                chosen[gap.id] = item
                selected.insert(gap.id)
            }
        }
        .task {
            // A linked pack beyond the first page of packs is fetched by id
            // before the sheet decides the trip has none.
            guard let packId, pack == nil else { return }
            isLookingUpPack = true
            await packsViewModel.lookUpPack(packId)
            isLookingUpPack = false
        }
        .task(id: hasItems) {
            // Opened from a trip, the check runs once the pack's gear is known,
            // which can be after the sheet appears while packs still load.
            if trip != nil, hasItems, case .idle = phase { run() }
        }
        .onDisappear { runTask?.cancel() }
    }

    private var closeButton: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Close") { dismiss() }
                .accessibilityIdentifier("gap_close")
        }
    }

    private func emptyState(title: String, symbol: String, body: String, id: String) -> some View {
        ContentUnavailableView {
            Label(title, systemImage: symbol)
        } description: {
            Text(body)
        }
        .accessibilityIdentifier(id)
    }

    // MARK: - Trip step

    private var tripChooser: some View {
        List {
            Section {
                Button {
                    plannedTrip = nil
                    path.append(.details)
                } label: {
                    chooserRow(
                        symbol: "pencil",
                        title: "Enter Trip Details",
                        subtitle: "Use this for a trip you haven't planned yet."
                    )
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("gap_enter_details")
            } header: {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Which trip is this pack for?")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(.primary)
                    Text("We'll check \(pack?.name ?? "this pack") against the trip's activity, place and dates.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .textCase(nil)
                .padding(.bottom, 8)
            }

            Section("Your Trips") {
                ForEach(upcomingTrips) { trip in
                    Button {
                        UserAction.start { pick(trip) }
                    } label: {
                        chooserRow(
                            symbol: trip.plannedActivity?.symbol ?? "map",
                            title: trip.name,
                            subtitle: [trip.location?.name, trip.dateRange.nilIfEmpty]
                                .compactMap { $0 }
                                .joined(separator: " · ")
                                .nilIfEmpty
                        )
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("gap_trip_\(trip.id)")
                }
            }
        }
        .macReadableList()
    }

    private func chooserRow(symbol: String, title: String, subtitle: String?) -> some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.body.weight(.medium))
                .foregroundStyle(Color.accentColor)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(.primary)
                if let subtitle {
                    Text(subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
        }
        .contentShape(Rectangle())
    }

    private var detailsForm: some View {
        Form {
            Section {
                Text("Tell us about the trip, and we'll check \(pack?.name ?? "this pack") for anything it's missing.")
                    .foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }

            Section("Activity") {
                ChoiceChipGrid(
                    options: TripActivity.plannable,
                    selection: Binding(get: { context.activity }, set: { if let value = $0 { context.activity = value } }),
                    label: \.label,
                    symbol: \.symbol,
                    identifier: { "gap_activity_\($0.rawValue)" }
                )
            }

            Section {
                HStack(spacing: 12) {
                    Button {
                        showingPlaceSearch = true
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "mappin.circle.fill")
                                .foregroundStyle(context.destination == nil ? Color.secondary : Color.red)
                                .frame(width: 28)
                            Text(context.destination ?? "Add a location")
                                .foregroundStyle(context.destination == nil ? Color.accentColor : Color.primary)
                                .lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("gap_location_field")
                    if context.destination != nil {
                        Button {
                            context.destination = nil
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.title3)
                                .symbolRenderingMode(.hierarchical)
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Remove Location")
                        .accessibilityIdentifier("gap_remove_location")
                    }
                }
            } header: {
                Text("Location")
            } footer: {
                Text("Adding a place lets the check account for its weather.")
            }

            Section("Trip Length") {
                ChoiceChipGrid(
                    options: GapTripLength.allCases,
                    selection: Binding(get: { context.tripLength }, set: { if let value = $0 { context.tripLength = value } }),
                    minimumWidth: 110,
                    label: \.label,
                    identifier: { "gap_length_\($0.rawValue)" }
                )
            }
        }
        .packRatFormStyle()
        .safeAreaInset(edge: .bottom) {
            bottomBar {
                Button {
                    plannedTrip = nil
                    UserAction.start { run() }
                } label: {
                    Label("Find Missing Gear", systemImage: "sparkles")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .accessibilityIdentifier("gap_run")
            }
        }
    }

    // MARK: - Results

    /// The trip's name, or for a trip described by hand, its activity.
    private var tripTitle: String { plannedTrip?.name ?? context.activity.label }

    /// The rest of the trip, wrapping rather than truncating.
    private var tripDetails: String {
        [plannedTrip == nil ? nil : context.activity.label, context.destination, context.tripLength.label]
            .compactMap { $0 }
            .joined(separator: " · ")
    }

    @ViewBuilder
    private var results: some View {
        Group {
            switch phase {
            case .idle, .loading:
                loadingList
            case .failed:
                VStack(spacing: 0) {
                    summaryBar
                    ContentUnavailableView {
                        Label("Couldn't Check Your Pack", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text("Check your connection and try again.")
                    } actions: {
                        Button("Try Again") { UserAction.start { run() } }
                            .buttonStyle(.borderedProminent)
                            .accessibilityIdentifier("gap_retry")
                    }
                    .frame(maxHeight: .infinity)
                }
                .accessibilityIdentifier("gap_error_state")
            case .loaded(let result) where result.gaps.isEmpty:
                VStack(spacing: 0) {
                    summaryBar
                    ContentUnavailableView {
                        Label("Your Pack Is Ready for This Trip", systemImage: "checkmark.circle")
                    } description: {
                        Text(result.summary?.nilIfEmpty ?? "Nothing important is missing for this trip.")
                    } actions: {
                        Button("Done") { dismiss() }
                            .buttonStyle(.borderedProminent)
                            .accessibilityIdentifier("gap_done")
                    }
                    .frame(maxHeight: .infinity)
                }
                .accessibilityIdentifier("gap_ready_state")
            case .loaded(let result):
                resultList(result)
            }
        }
        .navigationTitle("Find Missing Gear")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    /// The trip header above a full-screen state, outside a list.
    private var summaryBar: some View {
        tripHeader
            .padding(.horizontal)
            .padding(.vertical, 12)
            .readableWidth()
    }

    private var isLoading: Bool {
        if case .loading = phase { return true }
        return false
    }

    private var loadingList: some View {
        List {
            Section {
                summaryRow
            }
            Section {
                Text("Checking your pack against this trip…")
                    .foregroundStyle(.secondary)
                    .accessibilityIdentifier("gap_loading")
                Text("A short verdict on how ready the pack is for this trip goes here.")
                    .redacted(reason: .placeholder)
            }
            Section {
                ForEach(0..<3, id: \.self) { _ in
                    GapPlaceholderRow()
                }
            } header: {
                Text("Essential").redacted(reason: .placeholder)
            }
        }
        .macReadableList()
    }

    private var summaryRow: some View { tripHeader }

    /// What the check ran against: the trip's name as a headline and its
    /// details below, wrapping instead of cut off. Opened from a pack, Edit
    /// returns to the trip step; opened from a trip there is nothing to edit.
    private var tripHeader: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(tripTitle)
                    .font(.headline)
                    .fixedSize(horizontal: false, vertical: true)
                Text(tripDetails)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if trip == nil {
                Button("Edit") { editTrip() }
                    .buttonStyle(.borderless)
                    .disabled(isLoading || isAdding)
                    .accessibilityIdentifier("gap_edit_trip")
            }
        }
        .accessibilityIdentifier("gap_trip_summary")
    }

    private func resultList(_ result: GapAnalysisResult) -> some View {
        List {
            Section {
                summaryRow
            }
            if let summary = result.summary?.nilIfEmpty {
                Section {
                    Label {
                        Text(summary)
                    } icon: {
                        Image(systemName: "sparkles").foregroundStyle(Color.accentColor)
                    }
                    .accessibilityIdentifier("gap_summary")
                }
            }
            ForEach(GapPriority.allCases) { priority in
                let gaps = result.gaps.filter { $0.section == priority }
                if !gaps.isEmpty {
                    Section(priority.title) {
                        ForEach(gaps) { gap in
                            GapRow(
                                gap: gap,
                                match: match(for: gap),
                                isLoadingMatch: matches[gap.id] == nil,
                                hasAlternatives: (matches[gap.id]?.count ?? 0) > 1,
                                isSelected: selected.contains(gap.id) && match(for: gap) != nil,
                                onToggle: { toggle(gap) },
                                onSwap: { swapGap = gap },
                                onInfo: { infoGap = gap }
                            )
                        }
                    }
                    .accessibilityIdentifier("gap_section_\(priority.rawValue)")
                }
            }
        }
        .macReadableList()
        .task(id: result.gaps.map(\.id)) { await loadMatches(for: result.gaps) }
        .safeAreaInset(edge: .bottom) {
            bottomBar {
                if let addError {
                    Text(addError)
                        .font(.subheadline)
                        .foregroundStyle(.red)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Button {
                    UserAction.start { await addSelected(result) }
                } label: {
                    HStack(spacing: 8) {
                        if isAdding { ProgressView().controlSize(.small) }
                        Text(addTitle(result))
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(toAdd(result).isEmpty || isAdding)
                .accessibilityIdentifier("gap_add")
            }
        }
    }

    private func bottomBar(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(spacing: 8) { content() }
            .padding(.horizontal)
            .padding(.vertical, 12)
            .readableWidth()
            .frame(maxWidth: .infinity)
            .background(.bar)
    }

    private func addTitle(_ result: GapAnalysisResult) -> String {
        let count = toAdd(result).count
        if count == 0 { return "Select Gear to Add" }
        return "Add \(count) \(count == 1 ? "Item" : "Items")"
    }

    // MARK: - Actions

    private func match(for gap: GapSuggestion) -> CatalogItem? {
        chosen[gap.id] ?? matches[gap.id]?.first
    }

    private func toAdd(_ result: GapAnalysisResult) -> [GapSuggestion] {
        result.gaps.filter { selected.contains($0.id) && match(for: $0) != nil }
    }

    private func toggle(_ gap: GapSuggestion) {
        guard match(for: gap) != nil else { return }
        if selected.contains(gap.id) {
            selected.remove(gap.id)
        } else {
            selected.insert(gap.id)
        }
    }

    private func pick(_ trip: Trip) {
        plannedTrip = trip
        // Built from the pack's defaults, not the last trip picked, so nothing
        // from an earlier choice carries over.
        context = GapTripContext(pack: pack).applying(trip)
        run()
    }

    /// Back to the trip step: the details form, or the trip list above it.
    private func editTrip() {
        runTask?.cancel()
        if path.last == .results { path.removeLast() }
    }

    private func run() {
        if trip == nil, path.last != .results { path.append(.results) }
        phase = .loading
        matches = [:]
        chosen = [:]
        selected = []
        addError = nil
        addedSoFar = []
        guard let packId else { return }
        let context = context
        let source = plannedTrip
        runTask?.cancel()
        runTask = Task {
            do {
                let result = try await packsViewModel.service.analyzeGaps(
                    packId: packId,
                    destination: context.destination,
                    tripType: context.activity.rawValue,
                    duration: context.tripLength.days,
                    startDate: Self.localDay(source?.startDate) ?? Self.localDay(.now),
                    endDate: Self.localDay(source?.endDate)
                )
                guard !Task.isCancelled else { return }
                selected = Set(result.gaps.filter { $0.section == .mustHave }.map(\.id))
                phase = .loaded(result)
            } catch {
                guard !Task.isCancelled, !(error is CancellationError) else { return }
                phase = .failed
            }
        }
    }

    /// The calendar day, YYYY-MM-DD, of a stored trip date in the user's time zone.
    private static func localDay(_ iso: String?) -> String? {
        iso.flatMap(GapTripLength.tripDate).map(localDay)
    }

    private static func localDay(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    /// Finds catalog gear for every suggestion at once.
    private func loadMatches(for gaps: [GapSuggestion]) async {
        await withTaskGroup(of: (String, [CatalogItem]).self) { group in
            for gap in gaps where matches[gap.id] == nil {
                group.addTask {
                    let found = (try? await CatalogService.shared.semanticSearch(query: gap.suggestion, limit: 6)) ?? []
                    return (gap.id, found)
                }
            }
            for await (id, found) in group {
                matches[id] = found
            }
        }
    }

    private func addSelected(_ result: GapAnalysisResult) async {
        guard let pack else { return }
        let gaps = toAdd(result)
        guard !gaps.isEmpty else { return }
        isAdding = true
        addError = nil
        var failed: [GapSuggestion] = []
        for gap in gaps {
            guard let item = match(for: gap) else { continue }
            do {
                let added = try await packsViewModel.addItem(
                    to: pack.id,
                    name: item.name,
                    weight: item.weight,
                    weightUnit: item.weightUnit?.rawValue,
                    quantity: 1,
                    category: item.categories?.first,
                    consumable: gap.consumable,
                    worn: gap.worn,
                    notes: nil,
                    catalogItemId: item.id,
                    image: item.primaryImage,
                    context: modelContext
                )
                addedSoFar.append(added.id)
            } catch {
                failed.append(gap)
            }
        }
        isAdding = false

        if !failed.isEmpty {
            selected = Set(failed.map(\.id))
            let names = failed.map { match(for: $0)?.name ?? $0.suggestion }.joined(separator: ", ")
            addError = "Couldn't add \(names). Try again."
            return
        }

        onAdded?(GapAddition(packId: pack.id, packName: pack.name, itemIds: addedSoFar))
        dismiss()
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
