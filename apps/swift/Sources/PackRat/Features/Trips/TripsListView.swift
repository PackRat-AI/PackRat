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

    @ViewBuilder
    private var tripList: some View {
        List(selection: $selectedId) {
            if !upcomingTrips.isEmpty {
                Section("Upcoming") {
                    ForEach(upcomingTrips) { trip in
                        tripRow(trip)
                    }
                }
            }
            if !pastTrips.isEmpty {
                Section("Past") {
                    ForEach(pastTrips) { trip in
                        tripRow(trip)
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

    private var upcomingTrips: [Trip] {
        let today = Calendar.current.startOfDay(for: Date())
        return viewModel.filteredTrips
            .filter { ($0.startDate?.toDate() ?? .distantPast) >= today }
            .sorted { ($0.startDate ?? "") < ($1.startDate ?? "") }
    }

    private var pastTrips: [Trip] {
        let today = Calendar.current.startOfDay(for: Date())
        return viewModel.filteredTrips.filter { ($0.startDate?.toDate() ?? .distantPast) < today }
    }

    @ViewBuilder
    private func tripRow(_ trip: Trip) -> some View {
        Group {
            if isCompact {
                NavigationLink {
                    TripDetailView(trip: trip, viewModel: viewModel)
                } label: {
                    TripRowView(
                        trip: trip,
                        hasUnreadReport: unread.tripIds.contains(trip.id),
                        hasUnreadWeatherAlert: hasUnreadWeatherAlert(trip)
                    )
                }
            } else {
                TripRowView(
                    trip: trip,
                    hasUnreadReport: unread.tripIds.contains(trip.id),
                    hasUnreadWeatherAlert: hasUnreadWeatherAlert(trip)
                )
            }
        }
        .tag(trip.id)
        .task {
            if trip.id == viewModel.trips.last?.id {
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

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(trip.name)
                .font(.headline)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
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
        if trip.packId != nil {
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
