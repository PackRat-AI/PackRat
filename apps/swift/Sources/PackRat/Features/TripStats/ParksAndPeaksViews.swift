import MapKit
import SwiftUI

// MARK: - Stats screen cards

/// "N of 63" with a bar and the latest parks, opening the full checklist.
struct ParksCard: View {
    let record: TripParksAndPeaks
    let unit: TripDistanceUnit

    var body: some View {
        let visited = record.visitedParks
        NavigationLink {
            ParksChecklistView(unit: unit)
        } label: {
            StatsCard(title: "National Parks") {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(visited.count, format: .number)
                        .font(.title.weight(.bold))
                        .monospacedDigit()
                    Text("of \(NationalParks.count)")
                        .font(.title3)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }
                ProgressView(value: Double(visited.count), total: Double(NationalParks.count))
                    .tint(.green)
                Text(summary(visited))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        // No `.accessibilityElement(children: .combine)`: on a Mac it shrinks the
        // link's click area to the card's text. The link is one element already.
        .accessibilityLabel("National Parks, \(visited.count) of \(NationalParks.count) visited")
        .accessibilityIdentifier("trip_stats_parks_card")
    }

    private func summary(_ visited: [TripParksAndPeaks.ParkStatus]) -> String {
        guard !visited.isEmpty else {
            return "Trips inside a park tick it off. Add parks you visited before PackRat."
        }
        let latest = visited
            .sorted { ($0.visits.compactMap(\.date).max() ?? .distantPast) > ($1.visits.compactMap(\.date).max() ?? .distantPast) }
            .prefix(3)
            .map(\.park.name)
        return "Latest: " + latest.formatted(.list(type: .and))
    }
}

/// Peak count and highest summit, opening the full list. With no summits yet
/// it invites one instead of showing zeros.
struct PeaksCard: View {
    let record: TripParksAndPeaks
    let unit: TripDistanceUnit

    var body: some View {
        NavigationLink {
            PeaksListView(unit: unit)
        } label: {
            StatsCard(title: "Peaks") {
                if record.ascents.isEmpty {
                    HStack(spacing: 12) {
                        Image(systemName: "flag.fill")
                            .foregroundStyle(Color.accentColor)
                            .frame(width: 32, height: 32)
                            .background(Color.accentColor.opacity(0.12), in: Circle())
                        Text("Add the summits you reach in a trip's log, or add past climbs by hand.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        chevron
                    }
                } else {
                    HStack(alignment: .top, spacing: 16) {
                        figure("\(record.peakCount)", record.peakCount == 1 ? "Peak" : "Peaks")
                        if let highest = record.highest, let metres = highest.summit.elevationMeters {
                            figure(unit.formatElevation(metres), "Highest · \(highest.summit.name)")
                        }
                        Spacer(minLength: 0)
                        chevron
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("trip_stats_peaks_card")
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
    }

    private func figure(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title.weight(.bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
        }
    }
}

// MARK: - Shared record

extension AppState {
    /// The parks and peaks record over every finished trip and hand-added entry.
    var parksAndPeaks: TripParksAndPeaks {
        let stats = TripStats(trips: tripsVM.trips, packs: [])
        return TripParksAndPeaks(finished: stats.finished, entries: tripGoalsVM.entries)
    }
}

// MARK: - Parks checklist

struct ParksChecklistView: View {
    @Environment(AppState.self) private var appState
    let unit: TripDistanceUnit

    enum Filter: String, CaseIterable, Identifiable {
        case all = "All", visited = "Visited", notYet = "Not Yet"
        var id: String { rawValue }
    }

    @State private var filter: Filter = .all
    @State private var query = ""
    @State private var sharing: TripShareRequest?

    var body: some View {
        let record = appState.parksAndPeaks
        let rows = record.parks.filter { status in
            switch filter {
            case .all: return true
            case .visited: return status.isVisited
            case .notYet: return !status.isVisited
            }
        }
        .filter { query.isEmpty || $0.park.name.localizedCaseInsensitiveContains(query) || $0.park.states.contains(query.uppercased()) }

        List {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(record.visitedParks.count) of \(NationalParks.count) visited")
                        .font(.headline)
                    ProgressView(value: Double(record.visitedParks.count), total: Double(NationalParks.count))
                        .tint(.green)
                }
                .padding(.vertical, 4)
                Picker("Show", selection: $filter) {
                    ForEach(Filter.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .accessibilityIdentifier("parks_filter")
            }

            Section {
                ForEach(rows) { status in
                    NavigationLink {
                        ParkDetailView(code: status.park.code)
                    } label: {
                        ParkRow(status: status)
                    }
                    .accessibilityIdentifier("park_row_\(status.park.code)")
                }
            } footer: {
                Text("A trip counts when its location or route is inside the park. Boundaries from the National Park Service.")
            }
        }
        .macReadableList()
        .searchable(text: $query, prompt: "Park or state")
        .overlay {
            if rows.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .navigationTitle("National Parks")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                TripShareButton(accessibilityId: "parks_share") {
                    sharing = TripShareRequest(content: .parks(visited: Set(record.visitedParks.map(\.park.code))))
                }
            }
        }
        .sheet(item: $sharing) { request in
            TripShareSheet(content: request.content, unit: unit)
        }
        .accessibilityIdentifier("parks_checklist")
    }
}

private struct ParkRow: View {
    let status: TripParksAndPeaks.ParkStatus

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: status.isVisited ? "checkmark.circle.fill" : "circle")
                .font(.title3)
                .foregroundStyle(status.isVisited ? Color.green : Color.secondary.opacity(0.5))
            VStack(alignment: .leading, spacing: 2) {
                Text(status.park.name)
                Text(detail).font(.caption).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(status.isVisited ? .isSelected : [])
    }

    private var detail: String {
        let states = status.park.states.joined(separator: ", ")
        guard status.isVisited else { return states }
        let visits = status.visits.count == 1 ? "1 visit" : "\(status.visits.count) visits"
        if let first = status.firstVisit {
            return "\(states) · \(visits) · first \(first.formatted(.dateTime.month(.abbreviated).year()))"
        }
        return "\(states) · \(visits)"
    }
}

struct ParkDetailView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    let code: String

    @State private var addingVisit = false

    var body: some View {
        let status = appState.parksAndPeaks.parks.first { $0.park.code == code }
        List {
            if let status {
                Section {
                    parkMap(status.park)
                        .frame(height: 220)
                    .listRowInsets(EdgeInsets())
                }

                Section {
                    if status.visits.isEmpty {
                        Text("Not visited yet. A trip here ticks it off, or add a visit from before PackRat.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(status.visits) { visit in
                        VisitRow(visit: visit)
                            .deleteDisabled(visit.tripId != nil)
                            .macDeleteMenu("Delete Visit", isEnabled: visit.tripId == nil) {
                                Task { await appState.tripGoalsVM.deleteEntries(ids: [visit.id], context: modelContext) }
                            }
                    }
                    .onDelete { offsets in
                        let ids = offsets.map { status.visits[$0] }.filter { $0.tripId == nil }.map(\.id)
                        UserAction.start { await appState.tripGoalsVM.deleteEntries(ids: ids, context: modelContext) }
                    }
                    Button {
                        addingVisit = true
                    } label: {
                        Label("Add a Past Visit", systemImage: "plus")
                    }
                    .accessibilityIdentifier("park_add_visit")
                } header: {
                    Text("Visits")
                } footer: {
                    if status.visits.contains(where: { $0.tripId != nil }) {
                        Text("Visits from trips follow the trip. Change the trip to change them.")
                    }
                }
            }
        }
        .macReadableList()
        .navigationTitle(status?.park.name ?? "Park")
        .sheet(isPresented: $addingVisit) {
            DatedEntrySheet(title: "Add a Visit", dateLabel: "Visited on") { date in
                let entry = TripStatsEntry(
                    id: UUID().uuidString.lowercased(),
                    kind: .park,
                    parkCode: code,
                    date: date.map { TripGoal.dayString(from: $0) }
                )
                UserAction.start { await appState.tripGoalsVM.save(entry, context: modelContext) }
            }
        }
    }

    @ViewBuilder
    private func parkMap(_ park: NationalPark) -> some View {
        #if os(iOS)
        if OfflineMapStore.isEnabled {
            MapboxOutlineMap(rings: park.rings, tint: .systemGreen)
        } else {
            parkMapKitMap(park)
        }
        #else
        parkMapKitMap(park)
        #endif
    }

    private func parkMapKitMap(_ park: NationalPark) -> some View {
        Map(initialPosition: .rect(Self.rect(for: park)), interactionModes: [.zoom, .pan]) {
            ForEach(Array(park.rings.enumerated()), id: \.offset) { _, ring in
                MapPolygon(coordinates: ring)
                    .foregroundStyle(.green.opacity(0.18))
                    .stroke(.green, lineWidth: 1.5)
            }
        }
        .mapStyle(.standard(elevation: .realistic, pointsOfInterest: .excludingAll))
    }

    private static func rect(for park: NationalPark) -> MKMapRect {
        let corners = [
            CLLocationCoordinate2D(latitude: park.minLatitude, longitude: park.minLongitude),
            CLLocationCoordinate2D(latitude: park.maxLatitude, longitude: park.maxLongitude),
        ].map(MKMapPoint.init)
        let rect = MKMapRect(
            x: min(corners[0].x, corners[1].x),
            y: min(corners[0].y, corners[1].y),
            width: abs(corners[0].x - corners[1].x),
            height: abs(corners[0].y - corners[1].y)
        )
        return rect.insetBy(dx: -rect.width * 0.1, dy: -rect.height * 0.1)
    }
}

private struct VisitRow: View {
    @Environment(AppState.self) private var appState
    let visit: TripParksAndPeaks.Visit

    var body: some View {
        if let tripId = visit.tripId {
            Button {
                appState.selectedTripId = tripId
                appState.navItem = .trips
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(visit.tripName ?? "Trip")
                        if let date = visit.date {
                            Text(date.formatted(date: .abbreviated, time: .omitted)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                Text("Added by hand")
                Text(visit.date?.formatted(date: .abbreviated, time: .omitted) ?? "Date not recorded")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

/// A date, or "I don't remember", for a hand-added visit.
private struct DatedEntrySheet: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    let dateLabel: String
    let onSave: (Date?) -> Void

    @State private var knowsDate = true
    @State private var date = Calendar.current.startOfDay(for: .now)

    var body: some View {
        NavigationStack {
            Form {
                Toggle("I know the date", isOn: $knowsDate)
                if knowsDate {
                    DatePicker(dateLabel, selection: $date, in: ...Date.now, displayedComponents: .date)
                }
            }
            .packRatFormStyle()
            .navigationTitle(title)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onSave(knowsDate ? date : nil)
                        dismiss()
                    }
                    .accessibilityIdentifier("dated_entry_save")
                }
            }
        }
        .presentationDetents([.medium])
        .formSheetSize(minWidth: 420, minHeight: 280)
    }
}

// MARK: - Peaks list

struct PeaksListView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    let unit: TripDistanceUnit

    @State private var adding = false

    var body: some View {
        let record = appState.parksAndPeaks
        List {
            if !record.ascents.isEmpty {
                Section {
                    HStack(spacing: 24) {
                        figure("\(record.peakCount)", record.peakCount == 1 ? "Peak" : "Peaks")
                        figure("\(record.ascents.count)", record.ascents.count == 1 ? "Summit" : "Summits")
                        if let metres = record.highest?.summit.elevationMeters {
                            figure(unit.formatElevation(metres), "Highest")
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            Section {
                ForEach(record.ascents) { ascent in
                    AscentRow(ascent: ascent, unit: unit)
                        .deleteDisabled(ascent.tripId != nil)
                        .macDeleteMenu("Delete Summit", isEnabled: ascent.tripId == nil) {
                            Task { await appState.tripGoalsVM.deleteEntries(ids: [ascent.id], context: modelContext) }
                        }
                }
                .onDelete { offsets in
                    let ids = offsets.map { record.ascents[$0] }.filter { $0.tripId == nil }.map(\.id)
                    UserAction.start { await appState.tripGoalsVM.deleteEntries(ids: ids, context: modelContext) }
                }
            } footer: {
                if !record.ascents.isEmpty {
                    #if os(macOS)
                    Text("Summits from trips live in each trip's log. Control-click to remove one you added by hand.")
                    #else
                    Text("Summits from trips live in each trip's log. Swipe to remove one you added by hand.")
                    #endif
                }
            }
        }
        .macReadableList()
        .overlay {
            if record.ascents.isEmpty {
                ContentUnavailableView {
                    Label("No Summits Yet", systemImage: "flag")
                } description: {
                    Text("Add the peaks you reach in a trip's log, or add climbs from before PackRat here.")
                } actions: {
                    Button("Add a Past Summit") { adding = true }
                        .buttonStyle(.borderedProminent)
                }
            }
        }
        .navigationTitle("Peaks")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { adding = true } label: { Label("Add Summit", systemImage: "plus") }
                    .accessibilityIdentifier("peaks_add")
            }
        }
        .sheet(isPresented: $adding) {
            PastSummitEditor(unit: unit, region: PeakPickerView.region(
                route: [],
                location: appState.tripsVM.trips.activeTrips.compactMap(\.location).last
            ))
        }
        .accessibilityIdentifier("peaks_list")
    }

    private func figure(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title2.weight(.bold)).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
    }
}

private struct AscentRow: View {
    @Environment(AppState.self) private var appState
    let ascent: TripParksAndPeaks.Ascent
    let unit: TripDistanceUnit

    var body: some View {
        let detail = [ascent.summit.elevationMeters.map(unit.formatElevation), ascent.tripName ?? "Added by hand"]
            .compactMap { $0 }
            .joined(separator: " · ")
        let content = HStack(spacing: 10) {
            Image(systemName: "flag.fill").foregroundStyle(Color.accentColor)
            VStack(alignment: .leading, spacing: 2) {
                Text(ascent.summit.name).lineLimit(1)
                Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .layoutPriority(1)
            Spacer(minLength: 8)
            Text(ascent.date?.formatted(.dateTime.month(.abbreviated).year()) ?? "Undated")
                .font(.caption)
                .foregroundStyle(.secondary)
                .fixedSize()
        }
        .accessibilityElement(children: .combine)
        if let tripId = ascent.tripId {
            Button {
                appState.selectedTripId = tripId
                appState.navItem = .trips
            } label: { content.contentShape(Rectangle()) }
            .buttonStyle(.plain)
        } else {
            content
        }
    }
}

struct SummitRow: View {
    let summit: TripSummit
    let unit: TripDistanceUnit

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "flag.fill").foregroundStyle(Color.accentColor)
            VStack(alignment: .leading, spacing: 2) {
                Text(summit.name)
                if let metres = summit.elevationMeters {
                    Text(unit.formatElevation(metres)).font(.caption).foregroundStyle(.secondary).monospacedDigit()
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A climb from before PackRat: picked from the map, or typed in.
private struct PastSummitEditor: View {
    @Environment(AppState.self) private var appState
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss
    let unit: TripDistanceUnit
    let region: MKCoordinateRegion

    @State private var summit: TripSummit?
    @State private var choosing = false
    @State private var knowsDate = true
    @State private var date = Calendar.current.startOfDay(for: .now)

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if let summit {
                        SummitRow(summit: summit, unit: unit)
                        Button("Choose a Different Peak") { choosing = true }
                    } else {
                        Button {
                            choosing = true
                        } label: {
                            Label("Choose a Peak", systemImage: "mountain.2")
                        }
                        .accessibilityIdentifier("past_summit_choose")
                    }
                } header: {
                    Text("Peak")
                }
                Section {
                    Toggle("I know the date", isOn: $knowsDate)
                    if knowsDate {
                        DatePicker("Summited on", selection: $date, in: ...Date.now, displayedComponents: .date)
                    }
                }
            }
            .packRatFormStyle()
            .navigationTitle("Add a Past Summit")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", action: save)
                        .disabled(summit == nil)
                        .accessibilityIdentifier("past_summit_save")
                }
            }
            .peakPicker(isPresented: $choosing) {
                PeakPickerView(region: region, excluded: []) { summit = $0 }
            }
        }
        .formSheetSize(minWidth: 480, minHeight: 420)
    }

    private func save() {
        guard let summit else { return }
        let entry = TripStatsEntry(
            id: UUID().uuidString.lowercased(),
            kind: .summit,
            name: summit.name,
            elevationMeters: summit.elevationMeters,
            latitude: summit.latitude,
            longitude: summit.longitude,
            osmId: summit.osmId,
            date: knowsDate ? TripGoal.dayString(from: date) : nil
        )
        UserAction.start { await appState.tripGoalsVM.save(entry, context: modelContext) }
        dismiss()
    }
}

// MARK: - Peak picker

/// Named peaks from OpenStreetMap around a trip, for logging its summits.
///
/// Map and list are one selection (coordinated views): tapping a pin picks
/// out its row, and the selected peak is the only labelled pin. Peaks the
/// route passes over come first, the way Summits and Strava's summit
/// detection lead with what the track actually crossed; the rest follow by
/// distance from the route. Pan and "Search This Area" to look elsewhere; a
/// peak that isn't mapped can be typed in by hand.
struct PeakPickerView: View {
    @Environment(\.dismiss) private var dismiss
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    #endif

    /// Enough for the panel's title, the search field and the first row or two.
    static let peekHeight: CGFloat = 230
    @AppStorage("speedUnit") private var speedUnit: SpeedUnit = .mph

    let region: MKCoordinateRegion
    var route: [CLLocationCoordinate2D] = []
    let excluded: Set<String>
    let onPick: (TripSummit) -> Void

    private enum LoadState: Equatable {
        case loading, loaded, failed(String)
    }

    @State private var position: MapCameraPosition
    @State private var visibleRegion: MKCoordinateRegion?
    @State private var searchedRegion: MKCoordinateRegion?
    @State private var peaks: [NearbyPeak] = []
    @State private var state: LoadState = .loading
    @State private var query = ""
    @State private var selection: Int?
    @State private var cameraSettled = false
    /// Where the map came to rest on open, standing in for the first search's area.
    @State private var settledRegion: MKCoordinateRegion?
    @State private var detent: PresentationDetent = .medium
    @State private var typing = false
    @State private var typedName = ""
    @State private var typedElevation = ""
    /// In the side-by-side layout a click selects and Add commits, the way a
    /// Mac or iPad picker works; on a phone a tap on a row adds it straight away.
    private var confirmsSelection: Bool {
        #if os(iOS)
        horizontalSizeClass != .compact
        #else
        true
        #endif
    }

    init(
        region: MKCoordinateRegion,
        route: [CLLocationCoordinate2D] = [],
        excluded: Set<String>,
        onPick: @escaping (TripSummit) -> Void
    ) {
        self.region = region
        self.route = route
        self.excluded = excluded
        self.onPick = onPick
        _position = State(initialValue: Self.initialPosition(region: region, route: route))
    }

    /// Frames the whole route when there is one. A rect fit respects the
    /// map's safe area, so the route lands above the list panel.
    private static func initialPosition(region: MKCoordinateRegion, route: [CLLocationCoordinate2D]) -> MapCameraPosition {
        guard route.count >= 2 else { return .region(region) }
        let points = route.map(MKMapPoint.init)
        let minX = points.map(\.x).min() ?? 0, maxX = points.map(\.x).max() ?? 0
        let minY = points.map(\.y).min() ?? 0, maxY = points.map(\.y).max() ?? 0
        let rect = MKMapRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
        return .rect(rect.insetBy(dx: -rect.width * 0.25 - 500, dy: -rect.height * 0.25 - 500))
    }

    private var unit: TripDistanceUnit { TripDistanceUnit(speedUnit: speedUnit) }

    private var ranked: PeakSuggestions {
        PeakSuggestions(
            peaks: peaks.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) },
            route: route,
            center: (searchedRegion ?? region).center
        )
    }

    /// Layout follows Apple Maps: the map fills the screen and the list sits
    /// in a resizable panel over it (HIG, Sheets: detents and a grabber, with
    /// the map still usable behind the panel's lower heights). On iPhone that
    /// panel is a sheet; on iPad and Mac, where a sheet can't rest at a height,
    /// it's a fixed sidebar beside the map, as Maps does there.
    var body: some View {
        let ranked = ranked
        Group {
            #if os(iOS)
            if horizontalSizeClass == .compact {
                compactLayout(ranked)
            } else {
                sidebarLayout(ranked)
            }
            #else
            sidebarLayout(ranked)
            #endif
        }
        .task { await load(region) }
    }

    #if os(iOS)
    /// Full-screen map, list in a sheet that opens at half height and also
    /// rests at a peek or full height.
    private func compactLayout(_ ranked: PeakSuggestions) -> some View {
        // Inset the map's safe area by the panel's height so the camera
        // frames the route, and shows peaks, in the part of the map left visible.
        GeometryReader { geometry in
            map(ranked, bottomInset: detent == .height(Self.peekHeight) ? Self.peekHeight : geometry.size.height / 2)
        }
        .ignoresSafeArea()
        .overlay(alignment: .top) { searchAreaButton.padding(.top, 8) }
        // Back sits on the map, like Maps' floating controls, rather than
        // in the panel: leaving is about the screen, not the list.
        .overlay(alignment: .topLeading) { backButton.padding(.leading, 16).padding(.top, 8) }
        .sheet(isPresented: .constant(true)) {
            NavigationStack {
                listPanel(ranked)
                    .navigationTitle("Choose a Peak")
                    .navigationBarTitleDisplayMode(.inline)
            }
            .presentationDetents([.height(Self.peekHeight), .medium, .large], selection: $detent)
            .presentationDragIndicator(.visible)
            .presentationBackgroundInteraction(.enabled(upThrough: .medium))
            .presentationContentInteraction(.scrolls)
            .interactiveDismissDisabled()
            .alert("Enter a Peak", isPresented: $typing) {
                TextField("Name", text: $typedName)
                TextField("Elevation (\(unit.elevationSymbol))", text: $typedElevation)
                    .keyboardType(.numberPad)
                Button("Cancel", role: .cancel) {}
                Button("Add") { addTyped() }
            } message: {
                Text("For a peak that isn't on the map.")
            }
        }
        .onChange(of: selection) { _, id in
            // A pin tapped while the panel is low lifts it so the row shows.
            if id != nil, detent == .height(Self.peekHeight) { detent = .medium }
        }
    }

    private var backButton: some View {
        Button {
            dismiss()
        } label: {
            Image(systemName: "chevron.left")
                .font(.body.weight(.semibold))
                .frame(width: 44, height: 44)
                .background(.regularMaterial, in: Circle())
                .shadow(color: .black.opacity(0.2), radius: 4, y: 2)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Back")
        .accessibilityIdentifier("peak_picker_back")
    }
    #endif

    /// Map and list side by side, list leading, for regular widths.
    private func sidebarLayout(_ ranked: PeakSuggestions) -> some View {
        let selectedPeak = ranked.all.first { $0.peak.osmId == selection }
        let selectedTaken = selectedPeak.map { excluded.contains($0.peak.summit.peakKey) } ?? true
        return NavigationStack {
            HStack(spacing: 0) {
                listPanel(ranked)
                    .frame(width: 340)
                Divider()
                map(ranked)
                    .overlay(alignment: .top) { searchAreaButton.padding(.top, 10) }
            }
            .navigationTitle("Choose a Peak")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add Peak") {
                        guard let selectedPeak else { return }
                        onPick(selectedPeak.peak.summit)
                        dismiss()
                    }
                    .disabled(selectedTaken)
                    .accessibilityIdentifier("peak_picker_add")
                }
            }
        }

        .alert("Enter a Peak", isPresented: $typing) {
            TextField("Name", text: $typedName)
            TextField("Elevation (\(unit.elevationSymbol))", text: $typedElevation)
                #if os(iOS)
                .keyboardType(.numberPad)
                #endif
            Button("Cancel", role: .cancel) {}
            Button("Add") { addTyped() }
        } message: {
            Text("For a peak that isn't on the map.")
        }
        .formSheetSize(minWidth: 820, minHeight: 600)
    }

    /// The view the current results belong to: the opening view until the
    /// user searches somewhere else.
    private var lastSearchedView: MKCoordinateRegion? {
        searchedRegion.map { $0.differs(from: region) ? $0 : (settledRegion ?? $0) } ?? settledRegion
    }

    @ViewBuilder
    private var searchAreaButton: some View {
        if let visibleRegion, visibleRegion.differs(from: lastSearchedView) {
            Button {
                UserAction.start { await load(visibleRegion) }
            } label: {
                Label("Search This Area", systemImage: "magnifyingglass")
                    .font(.subheadline.weight(.semibold))
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .shadow(radius: 4, y: 2)
            .accessibilityIdentifier("peak_picker_search_area")
        }
    }

    private func listPanel(_ ranked: PeakSuggestions) -> some View {
        ScrollViewReader { proxy in
            list(ranked)
                .onChange(of: selection) { _, id in
                    guard let id else { return }
                    withAnimation { proxy.scrollTo(id, anchor: .center) }
                }
        }
    }

    @ViewBuilder
    private func map(_ ranked: PeakSuggestions, bottomInset: CGFloat = 0) -> some View {
        #if os(iOS)
        if OfflineMapStore.isEnabled {
            MapboxPeakMap(
                region: region,
                route: route,
                peaks: ranked.all.map { item in
                    MapboxPeakMap.Peak(
                        id: item.peak.osmId,
                        name: item.peak.name,
                        coordinate: CLLocationCoordinate2D(latitude: item.peak.latitude, longitude: item.peak.longitude),
                        isOnRoute: item.isOnRoute
                    )
                },
                selection: $selection,
                bottomInset: bottomInset,
                onSettle: noteCameraSettled(on:)
            )
            .accessibilityIdentifier("peak_picker_map")
        } else {
            mapKitMap(ranked, bottomInset: bottomInset)
        }
        #else
        mapKitMap(ranked, bottomInset: bottomInset)
        #endif
    }

    /// The first settle is the map framing itself, not the user moving it.
    private func noteCameraSettled(on visible: MKCoordinateRegion) {
        if !cameraSettled {
            cameraSettled = true
            settledRegion = visible
        }
        visibleRegion = visible
    }

    private func mapKitMap(_ ranked: PeakSuggestions, bottomInset: CGFloat) -> some View {
        Map(position: $position, selection: $selection) {
            if route.count >= 2 {
                MapPolyline(coordinates: route)
                    .stroke(.orange, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
            ForEach(ranked.all) { item in
                let coordinate = CLLocationCoordinate2D(latitude: item.peak.latitude, longitude: item.peak.longitude)
                if selection == item.peak.osmId {
                    Marker(item.peak.name, systemImage: "mountain.2.fill", coordinate: coordinate)
                        .tint(.orange)
                        .tag(item.peak.osmId)
                } else {
                    // Unlabelled dots: names on every pin are unreadable at
                    // this density, so only the selected peak is labelled.
                    Annotation(item.peak.name, coordinate: coordinate) {
                        Circle()
                            .fill(item.isOnRoute ? Color.orange : Color.brown.opacity(0.85))
                            .stroke(.white, lineWidth: 1.5)
                            .frame(width: item.isOnRoute ? 12 : 9, height: item.isOnRoute ? 12 : 9)
                    }
                    .annotationTitles(.hidden)
                    .tag(item.peak.osmId)
                }
            }
        }
        .mapStyle(.standard(elevation: .realistic, pointsOfInterest: .excludingAll))
        .safeAreaPadding(.bottom, bottomInset)
        .onMapCameraChange(frequency: .onEnd) { context in
            noteCameraSettled(on: context.region)
        }
        .accessibilityIdentifier("peak_picker_map")
    }

    @ViewBuilder
    private func list(_ ranked: PeakSuggestions) -> some View {
        List {
            // First, so a peak that isn't mapped never means scrolling past the list.
            Section {
                Button { typing = true } label: {
                    Label("Enter a Peak by Hand", systemImage: "square.and.pencil")
                        .foregroundStyle(Color.accentColor)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("peak_picker_by_hand")
                .listRowSeparator(.hidden)
            }

            switch state {
            case .loading:
                HStack(spacing: 8) {
                    ProgressView().inlineSpinnerSize()
                    Text("Finding peaks…").foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 6)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            case .failed(let message):
                VStack(alignment: .leading, spacing: 8) {
                    Text(message).foregroundStyle(.secondary)
                    if KeychainService.shared.sessionToken != nil {
                        Button("Try Again") { UserAction.start { await load(searchedRegion ?? region) } }
                    }
                }
            case .loaded:
                if ranked.all.isEmpty {
                    Text(peaks.isEmpty
                         ? "No named peaks here. Move the map or zoom out, then search this area."
                         : "No peaks match “\(query)”.")
                        .foregroundStyle(.secondary)
                }
                if !ranked.onRoute.isEmpty {
                    Section {
                        ForEach(ranked.onRoute) { row($0) }
                    } header: {
                        Text("On Your Route")
                    } footer: {
                        Text("Peaks your track passes within \(unit.formatShortDistance(PeakSuggestions.onRouteMeters)) of.")
                    }
                }
                if !ranked.nearby.isEmpty {
                    Section(route.count >= 2 ? "Nearby" : "Peaks in This Area") {
                        ForEach(ranked.nearby) { row($0) }
                    }
                }
            }

            Section {
                EmptyView()
            } footer: {
                Text("Peak data © OpenStreetMap contributors.")
            }
        }
        .macReadableList()
        // Our own field pinned under the panel's title: the system search
        // field is glass, and glass on a glass panel over a map disappears.
        #if os(iOS)
        .safeAreaInset(edge: .top, spacing: 0) { filterField }
        #else
        .sheetSearchField(text: $query, prompt: "Filter peaks", focusOnAppear: false)
        #endif
    }

    #if os(iOS)
    private var filterField: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField("Filter peaks", text: $query)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .submitLabel(.search)
            if !query.isEmpty {
                Button {
                    query = ""
                } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.tertiary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear filter")
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 44)
        // Half-strength, like the list's rows: enough to read as a field
        // without outranking them.
        .background(Color(.systemBackground).opacity(0.55), in: Capsule())
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .accessibilityIdentifier("peak_picker_filter")
    }
    #endif

    private func row(_ item: PeakSuggestions.Item) -> some View {
        let taken = excluded.contains(item.peak.summit.peakKey)
        let detail = [
            item.peak.elevationMeters.map(unit.formatElevation),
            item.isOnRoute ? "On route" : "\(unit.formatShortDistance(item.distanceMeters)) \(route.count >= 2 ? "from route" : "away")",
        ].compactMap { $0 }.joined(separator: " · ")
        return Button {
            if confirmsSelection {
                selection = item.peak.osmId
            } else {
                onPick(item.peak.summit)
                dismiss()
            }
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.peak.name).lineLimit(1)
                    Text(detail).font(.caption).foregroundStyle(.secondary).monospacedDigit()
                }
                Spacer()
                if taken {
                    Image(systemName: "checkmark").foregroundStyle(Color.accentColor)
                } else if confirmsSelection {
                    Image(systemName: selection == item.peak.osmId ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(Color.accentColor)
                } else {
                    Image(systemName: "plus.circle").foregroundStyle(Color.accentColor)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(taken)
        .listRowBackground(selection == item.peak.osmId ? Color.orange.opacity(0.18) : nil)
        .id(item.peak.osmId)
        .accessibilityLabel("\(item.peak.name), \(detail)")
        .accessibilityHint(taken ? "Already added" : (confirmsSelection ? "Selects this summit" : "Adds this summit"))
        .accessibilityIdentifier("peak_option_\(item.peak.osmId)")
    }

    private func load(_ region: MKCoordinateRegion) async {
        searchedRegion = region
        guard KeychainService.shared.sessionToken != nil else {
            state = .failed("Sign in to search mapped peaks. You can still enter a peak by hand.")
            return
        }
        state = .loading
        let box = PeakPickerView.box(around: region)
        do {
            peaks = try await TripStatsService.shared.nearbyPeaks(
                south: box.south, west: box.west, north: box.north, east: box.east
            )
            state = .loaded
        } catch {
            state = .failed(NetworkMonitor.shared.isConnected
                ? "Couldn't load peaks right now. Try again in a moment, or enter the peak by hand."
                : "You're offline. Enter the peak by hand, or try again when you're connected.")
        }
    }

    private func addTyped() {
        let name = typedName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let elevation = Double(typedElevation.trimmingCharacters(in: .whitespaces)).map(unit.metres(fromElevation:))
        let center = (searchedRegion ?? region).center
        onPick(TripSummit(name: name, elevationMeters: elevation, latitude: center.latitude, longitude: center.longitude, osmId: nil))
        dismiss()
    }

    // MARK: Regions

    /// The server takes boxes up to 1° × 1.5°; a wider view is trimmed to its middle.
    static func box(around region: MKCoordinateRegion) -> (south: Double, west: Double, north: Double, east: Double) {
        let latSpan = min(max(region.span.latitudeDelta, 0.02), 0.98) / 2
        let lonSpan = min(max(region.span.longitudeDelta, 0.02), 1.48) / 2
        let center = region.center
        return (
            max(center.latitude - latSpan, -90),
            max(center.longitude - lonSpan, -180),
            min(center.latitude + latSpan, 90),
            min(center.longitude + lonSpan, 180)
        )
    }

    /// Around the route when there is one, else the trip's location, else the continental US.
    static func region(route: [CLLocationCoordinate2D], location: TripLocation?) -> MKCoordinateRegion {
        if route.count >= 2 {
            let lats = route.map(\.latitude), lons = route.map(\.longitude)
            let minLat = lats.min() ?? 0, maxLat = lats.max() ?? 0
            let minLon = lons.min() ?? 0, maxLon = lons.max() ?? 0
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2),
                span: MKCoordinateSpan(
                    latitudeDelta: max((maxLat - minLat) * 1.3, 0.08),
                    longitudeDelta: max((maxLon - minLon) * 1.3, 0.08)
                )
            )
        }
        if let location {
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: location.latitude, longitude: location.longitude),
                span: MKCoordinateSpan(latitudeDelta: 0.3, longitudeDelta: 0.3)
            )
        }
        return MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 39.5, longitude: -105.8),
            span: MKCoordinateSpan(latitudeDelta: 0.6, longitudeDelta: 0.8)
        )
    }
}

extension View {
    /// Full screen on iPhone, so the picker's map can fill it under its list
    /// panel; a sheet elsewhere.
    @ViewBuilder
    func peakPicker<Picker: View>(isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Picker) -> some View {
        #if os(iOS)
        fullScreenCover(isPresented: isPresented, content: content)
        #else
        sheet(isPresented: isPresented, content: content)
        #endif
    }
}

private extension MKCoordinateRegion {
    /// True once the map has moved or zoomed enough to be worth a new search.
    func differs(from other: MKCoordinateRegion?) -> Bool {
        guard let other else { return true }
        let moved = abs(center.latitude - other.center.latitude) > span.latitudeDelta * 0.25
            || abs(center.longitude - other.center.longitude) > span.longitudeDelta * 0.25
        let zoomed = abs(span.latitudeDelta - other.span.latitudeDelta) > other.span.latitudeDelta * 0.4
        return moved || zoomed
    }
}
