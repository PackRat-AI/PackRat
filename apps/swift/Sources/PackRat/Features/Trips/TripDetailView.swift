import SwiftUI
import MapKit
import CoreLocation

struct TripDetailView: View {
    /// The trip as it was when this screen opened. Read `trip` instead: a pushed
    /// destination keeps its original value, so an edit made from this screen
    /// (linking a pack, moving the dates) would otherwise never show here.
    private let openedTrip: Trip
    let viewModel: TripsViewModel

    init(trip: Trip, viewModel: TripsViewModel) {
        openedTrip = trip
        self.viewModel = viewModel
    }

    private var trip: Trip {
        viewModel.trips.first { $0.id == openedTrip.id } ?? openedTrip
    }

    /// Over once it's been finished or its last day has passed, the point a
    /// trip can be logged.
    private var isFinished: Bool {
        if trip.lifecycle == .complete { return true }
        guard let end = (trip.endDate ?? trip.startDate)?.toDate() else { return false }
        return Calendar.current.startOfDay(for: end) < Calendar.current.startOfDay(for: .now)
    }

    private var route: [CLLocationCoordinate2D] {
        trip.log?.route.map(Polyline.decode) ?? []
    }

    @State private var showingEditSheet = false
    /// The trip's pack pushed on top of the trip; `true` opens it in packing mode.
    @State private var pushedPack: PackRoute?

    struct PackRoute: Hashable {
        let packId: String
        let packing: Bool
    }
    @State private var showingFullScreenMap = false
    @State private var showingGapAnalysis = false
    @State private var gapAddition: GapAddition?
    @Environment(AppState.self) private var appState
    @Environment(\.weightUnit) private var weightUnit

    private var coordinate: CLLocationCoordinate2D? {
        guard let lat = trip.location?.latitude, let lon = trip.location?.longitude,
              lat != 0 || lon != 0
        else { return nil }
        return CLLocationCoordinate2D(latitude: lat, longitude: lon)
    }

    private var mapModel: TripMapModel? {
        coordinate.map {
            TripMapModel(trip: trip, coordinate: $0, loggedRoute: route, plannedRoute: plannedRouteCoordinates)
        }
    }

    private var hasOverviewDetails: Bool {
        !trip.dateRange.isEmpty
        || trip.plannedActivity != nil
        || trip.location?.name?.isEmpty == false
        || trip.description?.isEmpty == false
        || trip.notes?.isEmpty == false
    }

    private var remindersEnabled: Bool {
        FeatureFlagStore.shared.isEnabled(TripReminderPlanner.flagKey)
    }

    private var safetyEnabled: Bool { SafetyCheckInStore.isEnabled }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                #if os(iOS)
                if safetyEnabled {
                    TripSafetySection(trip: trip, viewModel: viewModel)
                        .padding(.top, 8)
                }
                #endif

                if remindersEnabled, TripReminderPlanner.isDepartureNear(trip, now: Date()) {
                    TripReadinessCard(
                        trip: trip,
                        onLinkPack: { showingEditSheet = true },
                        onStartPacking: { pushedPack = PackRoute(packId: $0, packing: true) }
                    )
                        .padding(.top, 8)
                }

                metaCards
                    .padding(.top, 8)

                #if os(iOS)
                if TripTrackingSection.shows(for: trip) {
                    TripTrackingSection(trip: trip, viewModel: viewModel)
                }
                #endif
                if FeatureFlagStore.shared.isEnabled(TripWeatherSection.flagKey) {
                    TripWeatherSection(trip: trip, viewModel: viewModel)
                }

                if isFinished, NavItem.tripStats.isFeatureEnabled {
                    TripLogSection(trip: trip, viewModel: viewModel)
                }

                // Map — shown when the trip has coordinates
                if let model = mapModel {
                    TripMapCard(model: model, onExpand: { showingFullScreenMap = true }) {
                        #if os(iOS)
                        if OfflineMapStore.isEnabled, !isFinished {
                            OfflineMapRow(area: OfflineMapStore.shared.area(forTrip: trip.id), idPrefix: "trip", compact: true) {
                                OfflineAreaPickerView(
                                    initialCenter: model.coordinate,
                                    suggestedName: trip.name,
                                    tripId: trip.id,
                                    tripEndDate: (trip.endDate ?? trip.startDate)?.toDate()
                                )
                            }
                        }
                        #endif
                    }
                    .padding(.horizontal)
                }

                TripTrailConditionsSection(trip: trip)

                if let desc = trip.description, !desc.isEmpty {
                    labeledSection("Description") {
                        Text(desc).font(.body)
                    }
                }

                if let notes = trip.notes, !notes.isEmpty {
                    labeledSection("Notes") {
                        Text(notes)
                            .font(.body)
                            .foregroundStyle(.secondary)
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(.fill.secondary, in: RoundedRectangle(cornerRadius: 10))
                    }
                }

                if !hasOverviewDetails {
                    ContentUnavailableView {
                        Label("No Trip Details", systemImage: "map")
                            .symbolRenderingMode(.hierarchical)
                    } description: {
                        Text("Add dates, a location, notes, and a linked pack to make this trip easier to plan.")
                    } actions: {
                        Button("Edit Trip") { showingEditSheet = true }
                            .buttonStyle(.borderedProminent)
                    }
                    .padding(.horizontal)
                    .frame(maxWidth: .infinity, minHeight: 220)
                }

                packSection

                if safetyEnabled {
                    PlannedRouteSection(trip: trip, viewModel: viewModel)
                }

                if remindersEnabled, !isFinished {
                    TripChecklistSection(trip: trip, viewModel: viewModel)
                    TripRemindersRow(trip: trip)
                }
            }
            .padding(.bottom)
            .readableWidth()
        }
        #if os(iOS)
        .voiceBar {
            if TripVoiceBar.shows(for: trip) {
                TripVoiceBar(
                    trip: trip,
                    pack: trip.packId.flatMap { id in appState.packsVM.packs.first { $0.id == id } },
                    viewModel: viewModel
                )
            }
        }
        #endif
        .navigationTitle(trip.name)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.large)
        #endif
        .toolbar {
            #if os(iOS)
            if safetyEnabled, SafetyCheckInStore.shared.checkIn(forTrip: trip.id) != nil {
                ToolbarItem(placement: .primaryAction) {
                    Image(systemName: "shield.lefthalf.filled")
                        .foregroundStyle(.green)
                        .accessibilityLabel("Safety check-in active")
                        .accessibilityIdentifier("trip_safety_shield")
                }
            }
            #endif
            ToolbarItem(placement: .primaryAction) {
                Button("Edit", systemImage: "pencil") { showingEditSheet = true }
                    .accessibilityIdentifier("trip_detail_edit_button")
            }
            if !isFinished {
                ToolbarItem(placement: .primaryAction) {
                    Menu("More", systemImage: "ellipsis.circle") {
                        Button("Find Missing Gear", systemImage: "sparkle.magnifyingglass") {
                            showingGapAnalysis = true
                        }
                        .accessibilityIdentifier("trip_detail_find_missing_gear")
                    }
                    .accessibilityIdentifier("trip_detail_more_menu")
                }
            }
        }
        .sheet(isPresented: $showingEditSheet) {
            TripFormView(viewModel: viewModel, existingTrip: trip)
        }
        .sheet(isPresented: $showingGapAnalysis) {
            GapAnalysisSheet(
                packId: trip.packId,
                packsViewModel: appState.packsVM,
                tripsViewModel: viewModel,
                trip: trip,
                onAdded: { gapAddition = $0 }
            )
        }
        .gapAdditionConfirmation($gapAddition, packsViewModel: appState.packsVM)
        #if os(iOS)
        .fullScreenCover(isPresented: $showingFullScreenMap) {
            if let model = mapModel { TripFullScreenMap(model: model) }
        }
        #else
        .sheet(isPresented: $showingFullScreenMap) {
            if let model = mapModel { TripFullScreenMap(model: model) }
        }
        #endif
        .navigationDestination(item: $pushedPack) { route in
            if let pack = appState.packsVM.packs.first(where: { $0.id == route.packId }) {
                PackDetailView(pack: pack, viewModel: appState.packsVM, startInPackingMode: route.packing)
            }
        }
    }

    @ViewBuilder
    private var packSection: some View {
        let linkedPack = appState.packsVM.packs.first(where: { $0.id == trip.packId })
        labeledSection("Pack") {
            if let pack = linkedPack {
                let packing = packingState(pack)
                VStack(spacing: 10) {
                    Button {
                        pushedPack = PackRoute(packId: pack.id, packing: false)
                    } label: {
                        HStack(spacing: 12) {
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(Color.blue.gradient)
                                .frame(width: 30, height: 30)
                                .overlay {
                                    Image(systemName: "backpack.fill")
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(.white)
                                }

                            VStack(alignment: .leading, spacing: 2) {
                                Text(pack.name).font(.callout.bold())
                                packStatus(packing)
                            }
                            Spacer()
                            if let total = pack.totalWeight {
                                Text(pack.formattedWeight(total, in: weightUnit))
                                    .font(.callout.monospacedDigit().bold())
                                    .foregroundStyle(.tint)
                            }
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                        // Padding, background and shape inside the label, so the
                        // whole card clicks on a Mac, not just its text.
                        .padding(14)
                        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    // Packing and pre-trip prep are over once the trip is.
                    if !isFinished {
                    Button {
                        pushedPack = PackRoute(packId: pack.id, packing: true)
                    } label: {
                        Label(packingButtonTitle(packing), systemImage: packing.progress == .done ? "checkmark.circle" : "checklist")
                            .font(.callout.weight(.semibold))
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.large)
                    .accessibilityIdentifier("trip_detail_start_packing")

                    findMissingGearButton
                    }
                }
            } else {
                HStack(spacing: 10) {
                    Button {
                        showingEditSheet = true
                    } label: {
                        Label("Link a Pack", systemImage: "plus.circle")
                            .font(.callout)
                    }
                    .buttonStyle(.bordered)
                    if !isFinished {
                        Button {
                            showingGapAnalysis = true
                        } label: {
                            Label("Find Missing Gear", systemImage: "sparkle.magnifyingglass")
                                .font(.callout)
                        }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("trip_detail_pack_find_missing_gear")
                    }
                }
            }
        }
    }

    private var findMissingGearButton: some View {
        Button {
            showingGapAnalysis = true
        } label: {
            Label("Find Missing Gear", systemImage: "sparkle.magnifyingglass")
                .font(.callout.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .accessibilityIdentifier("trip_detail_pack_find_missing_gear")
    }

    private func packingState(_ pack: Pack) -> TripReminderPlanner.PackState {
        let packed = Set(PackingModeStore.shared.packedItems(in: pack.id).filter(\.value).keys)
        return TripReminderPlanner.PackState(pack: pack, packedItemIds: packed)
    }

    /// Item count, or how far packing has got once it has started — so "All
    /// packed" shows on the trip whether or not the readiness card is up.
    @ViewBuilder
    private func packStatus(_ state: TripReminderPlanner.PackState) -> some View {
        switch state.progress {
        case .done:
            Label("All packed", systemImage: "checkmark.circle.fill")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.green)
                .accessibilityIdentifier("trip_detail_all_packed")
        case .partial(let packed, let total) where packed > 0:
            Text("\(packed) of \(total) packed")
                .font(.caption)
                .foregroundStyle(.secondary)
        case .partial(_, let total):
            Text("\(total) items")
                .font(.caption)
                .foregroundStyle(.secondary)
        case .empty, .noPack:
            Text("0 items")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private func packingButtonTitle(_ state: TripReminderPlanner.PackState) -> String {
        switch state.progress {
        case .done: "Review Packing"
        case .partial(let packed, _) where packed > 0: "Continue Packing"
        default: "Start Packing"
        }
    }

    @ViewBuilder
    private var metaCards: some View {
        if !trip.dateRange.isEmpty || trip.plannedActivity != nil
            || (coordinate == nil && trip.location?.name?.isEmpty == false) {
            HStack(spacing: 10) {
                if !trip.dateRange.isEmpty {
                    metaCard("Dates", trip.dateRange, symbol: "calendar", color: .blue)
                }
                if let activity = trip.plannedActivity {
                    metaCard("Activity", activity.label, symbol: activity.symbol, color: .green)
                        .accessibilityIdentifier("trip_detail_activity")
                }
                if coordinate == nil, let loc = trip.location?.name, !loc.isEmpty {
                    metaCard("Location", loc, symbol: "mappin.circle.fill", color: .red)
                }
            }
            .padding(.horizontal)
        }
    }

    private func metaCard(_ label: String, _ value: String, symbol: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(label, systemImage: symbol).font(.caption).foregroundStyle(color)
            Text(value).font(.callout.bold()).lineLimit(2)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
    }

    private var plannedRouteCoordinates: [CLLocationCoordinate2D] {
        (trip.plannedRoute ?? []).map {
            CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude)
        }
    }

    private func labeledSection(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased())
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            content()
        }
        .padding(.horizontal)
    }
}

#if os(iOS)
private extension View {
    /// The voice bar pinned under the trip page. On iOS 26 it's a safe-area
    /// bar, so the page blurs out beneath it the way it does under a toolbar
    /// and the hint under Hold to Talk stays readable over anything.
    @ViewBuilder
    func voiceBar(@ViewBuilder _ content: () -> some View) -> some View {
        if #available(iOS 26, *) {
            safeAreaBar(edge: .bottom, content: content)
        } else {
            safeAreaInset(edge: .bottom, content: content)
        }
    }
}
#endif
