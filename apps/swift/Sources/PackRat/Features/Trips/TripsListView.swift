import SwiftUI
import SwiftData

struct TripsListView: View {
    @Bindable var viewModel: TripsViewModel
    @Binding var selectedId: String?
    @State private var showingCreateSheet = false
    @State private var needsRefresh = false
    @State private var tripPendingDeletion: Trip?
    /// A trip opened from outside the list (deep link, reminder tap) on compact
    /// iOS, where rows push through their own `NavigationLink` and the list
    /// keeps no selection — so an outside selection has to push by itself.
    @State private var linkedTripId: String?
    @State private var unread = TrailReportUnreadStore.shared
    @State private var conditions = TripConditionsStore.shared
    @State private var alertReads = TripWeatherAlertReads.shared
    @State private var segment: TripTiming.Segment = .upcoming
    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    private var isCompact: Bool { horizontalSizeClass == .compact }
    #else
    private var isCompact: Bool { false }
    #endif

    var body: some View {
        Group {
            if viewModel.isLoading && viewModel.trips.isEmpty && !viewModel.isCacheLoaded {
                ProgressView("Loading trips…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = viewModel.error, viewModel.trips.isEmpty {
                ErrorView(error, retry: { await viewModel.load(context: modelContext) })
                    .accessibilityIdentifier("trips_error_state")
            } else if viewModel.trips.isEmpty {
                EmptyStateView(
                    "No Trips Yet",
                    subtitle: "Plan your first adventure",
                    systemImage: "map",
                    actionLabel: "Plan Trip",
                    accessibilityIdentifier: "trips_empty_state",
                    action: { showingCreateSheet = true }
                )
            } else {
                tripList
            }
        }
        .navigationTitle("Trips")
        .searchable(text: $viewModel.searchText, prompt: "Search trips")
        .accessibilityIdentifier("trips_screen")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Plan Trip", systemImage: "plus") { showingCreateSheet = true }
                    .accessibilityIdentifier("trips_plan_trip_button")
                    #if os(iOS)
                    // On Mac the File menu's New Trip owns ⇧⌘N.
                    .keyboardShortcut("n", modifiers: [.command, .shift])
                    #endif
            }
        }
        .task { await viewModel.load(context: modelContext) }
        .task { await unread.refresh() }
        .userRefreshable {
            await viewModel.load(context: modelContext)
            await unread.refresh()
        }
        .sheet(isPresented: $showingCreateSheet) {
            TripFormView(viewModel: viewModel)
        }
        .focusedSceneValue(\.newTripAction, $showingCreateSheet)
        .focusedSceneValue(\.refreshAction, $needsRefresh)
        .onChange(of: needsRefresh) { _, new in
            if new { UserAction.start { await viewModel.load(context: modelContext) }; needsRefresh = false }
        }
        // Held in its own state rather than bound to `selectedId`: driving the
        // destination from the shared selection re-rendered the list in a loop.
        .navigationDestination(item: $linkedTripId) { id in
            if let trip = viewModel.trips.first(where: { $0.id == id }) {
                TripDetailView(trip: trip, viewModel: viewModel)
            } else {
                ContentUnavailableView("Trip Not Found", systemImage: "map")
            }
        }
        .onChange(of: selectedId, initial: true) { _, id in
            guard isCompact, let id else { return }
            linkedTripId = id
            // Consumed, so the same trip opened from a reminder again still pushes.
            selectedId = nil
        }
    }

    private var isSearching: Bool { !viewModel.searchText.trimmingCharacters(in: .whitespaces).isEmpty }

    /// Search runs across Upcoming and Past; otherwise the chosen segment.
    private var visibleTrips: [Trip] {
        if isSearching { return viewModel.filteredTrips }
        let split = TripTiming.split(viewModel.trips, now: Date())
        return segment == .upcoming ? split.upcoming : split.past
    }

    @ViewBuilder
    private var tripList: some View {
        let trips = visibleTrips
        List(selection: $selectedId) {
            // Inside the list rather than pinned above it, so it scrolls with
            // the rows and the large title stays clear of it.
            if !isSearching {
                Picker("Trips", selection: $segment) {
                    ForEach(TripTiming.Segment.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
                .accessibilityIdentifier("trips_timing_segments")
            }
            if trips.isEmpty {
                emptyListState
                    .frame(maxWidth: .infinity)
                    .padding(.top, 40)
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
            } else {
                Section {
                    ForEach(trips) { trip in
                        tripRow(trip, isLast: trip.id == trips.last?.id)
                    }
                }
            }
        }
        .accessibilityIdentifier("trips_list")
        #if os(macOS)
        .onDeleteCommand {
            tripPendingDeletion = viewModel.trips.first { $0.id == selectedId }
        }
        .alert(
            "Delete \(tripPendingDeletion?.name ?? "Trip")?",
            isPresented: Binding(get: { tripPendingDeletion != nil }, set: { if !$0 { tripPendingDeletion = nil } }),
            presenting: tripPendingDeletion
        ) { trip in
            Button("Delete", role: .destructive) {
                UserAction.start { await viewModel.deleteTrip(trip.id, context: modelContext) }
            }
            Button("Cancel", role: .cancel) {}
        } message: { trip in
            Text("\"\(trip.name)\" will be deleted. This cannot be undone.")
        }
        #endif
    }

    @ViewBuilder
    private var emptyListState: some View {
        if isSearching {
            ContentUnavailableView.search(text: viewModel.searchText)
        } else if segment == .upcoming {
            ContentUnavailableView {
                Label("No upcoming trips yet.", systemImage: "map")
            } description: {
                Text("You have no trips scheduled. Plan your next adventure and it will appear here.")
            } actions: {
                Button("Plan Trip") { showingCreateSheet = true }
                    .buttonStyle(.borderedProminent)
            }
            .accessibilityIdentifier("trips_upcoming_empty_state")
        } else {
            ContentUnavailableView(
                "No past trips yet.",
                systemImage: "clock.arrow.circlepath",
                description: Text("Trips move here once they end.")
            )
            .accessibilityIdentifier("trips_past_empty_state")
        }
    }

    /// How much of the trip's pack is ticked off, e.g. "18 of 24 packed".
    private func packedLabel(_ trip: Trip) -> String? {
        guard let packId = trip.packId,
              let pack = appState.packsVM.packs.first(where: { $0.id == packId })
        else { return nil }
        let ids = pack.activeItems.map(\.id)
        guard !ids.isEmpty else { return nil }
        let packed = PackingModeStore.shared.packedCount(in: packId, among: ids)
        return "\(packed) of \(ids.count) packed"
    }

    @ViewBuilder
    private func tripRow(_ trip: Trip, isLast: Bool) -> some View {
        let showsUpcomingStatus = !isSearching && segment == .upcoming
        let status = showsUpcomingStatus ? TripTiming.status(for: trip, now: Date()) : nil
        let packed = showsUpcomingStatus ? packedLabel(trip) : nil
        Group {
            if isCompact {
                NavigationLink {
                    TripDetailView(trip: trip, viewModel: viewModel)
                } label: {
                    TripRowView(
                        trip: trip,
                        hasUnreadReport: unread.tripIds.contains(trip.id),
                        hasUnreadWeatherAlert: hasUnreadWeatherAlert(trip),
                        status: status,
                        packedLabel: packed
                    )
                }
            } else {
                TripRowView(
                    trip: trip,
                    hasUnreadReport: unread.tripIds.contains(trip.id),
                    hasUnreadWeatherAlert: hasUnreadWeatherAlert(trip),
                    status: status,
                    packedLabel: packed
                )
            }
        }
        .tag(trip.id)
        .task {
            if isLast {
                await viewModel.loadMore()
            }
        }
        .contextMenu {
            #if os(macOS)
            OpenWindowButton(id: "trip", value: trip.id, label: "Open in New Window")
            Divider()
            #endif
            Button("Delete", systemImage: "trash", role: .destructive) {
                UserAction.start { await viewModel.deleteTrip(trip.id, context: modelContext) }
            }
        }
        .swipeActions(edge: .trailing) {
            Button(role: .destructive) {
                UserAction.start { await viewModel.deleteTrip(trip.id, context: modelContext) }
            } label: {
                Label("Delete", systemImage: "trash")
            }
        }
    }
}

extension TripsListView {
    /// An alert at the destination the user hasn't seen on this trip yet.
    /// Shows while the trip is upcoming or under way, never once it is over.
    fileprivate func hasUnreadWeatherAlert(_ trip: Trip) -> Bool {
        guard FeatureFlagStore.shared.isEnabled(TripWeatherSection.flagKey),
              TripConditionsStore.needsForecast(trip, now: Date()),
              let alertIds = conditions.conditions(for: trip.id)?.alerts.map(\.id)
        else { return false }
        return alertReads.hasUnread(tripId: trip.id, alertIds: alertIds)
    }
}

private struct TripRowView: View {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass

    let trip: Trip
    let hasUnreadReport: Bool
    var hasUnreadWeatherAlert = false
    /// "Underway", or a countdown to the start, on the Upcoming list only.
    var status: String?
    /// How much of the linked pack is packed, on the Upcoming list only.
    var packedLabel: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(trip.name)
                    .font(.headline)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                if let status {
                    Text(status)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(status == "Underway" ? Color.green : Color.accentColor)
                        .fixedSize()
                        .accessibilityIdentifier("trip_row_status")
                }
            }
            if horizontalSizeClass == .compact {
                VStack(alignment: .leading, spacing: 3) {
                    metadataItems
                }
                .lineLimit(1)
            } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) {
                        metadataItems
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        metadataItems
                    }
                }
                .lineLimit(1)
            }
        }
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private var metadataItems: some View {
        if hasUnreadWeatherAlert {
            Label("Weather alert", systemImage: "exclamationmark.triangle.fill")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.red)
                .accessibilityIdentifier("trip_row_weather_alert")
        }
        if hasUnreadReport {
            Label("New trail report", systemImage: "figure.hiking")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.tint)
                .accessibilityIdentifier("trip_row_new_trail_report")
        }
        if let loc = trip.location?.name {
            Label(loc, systemImage: "mappin")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        if !trip.dateRange.isEmpty {
            Label(trip.dateRange, systemImage: "calendar")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        if let packedLabel {
            Label(packedLabel, systemImage: "checklist")
                .font(.caption)
                .foregroundStyle(.secondary)
                .accessibilityIdentifier("trip_row_packed_progress")
        } else if trip.packId != nil {
            Label("Pack linked", systemImage: "backpack")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        if trip.isExcludedFromStats, NavItem.tripStats.isFeatureEnabled {
            Label("Not in Trip Stats", systemImage: "eye.slash")
                .font(.caption)
                .foregroundStyle(.secondary)
                .accessibilityIdentifier("trip_row_excluded_from_stats")
        }
    }
}
