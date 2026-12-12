import SwiftData
import SwiftUI

struct HomeView: View {
    var onOpenAssistant: (() -> Void)?

    @Environment(AppState.self) private var appState
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var showingSeasonSuggestions = false
    @State private var showingOfflineMaps = false
    @State private var homeSearchText = ""
    @AppStorage("speedUnit") private var speedUnit: SpeedUnit = .mph

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: Date())
        switch hour {
        case 5..<12: return "Good morning"
        case 12..<17: return "Good afternoon"
        default: return "Good evening"
        }
    }

    private var firstName: String {
        guard let firstName = authManager.currentUser?.firstName?.trimmingCharacters(in: .whitespacesAndNewlines),
              !firstName.isEmpty,
              !firstName.contains("@")
        else { return "" }
        return firstName
    }

    var body: some View {
        sizedBody
            // Home shows Packs/Trips/Items counts but used to have no loader of its
            // own, relying on the Packs and Trips tabs to populate the view models.
            // Those tabs are built lazily, so a fresh sign-in landed on Home with
            // empty arrays and rendered zeros until the user switched tabs.
            .task { await loadSummaryData() }
    }

    @ViewBuilder
    private var sizedBody: some View {
        if horizontalSizeClass == .compact {
            compactBody
        } else {
            regularBody
        }
    }

    /// Loads only when empty: returning to Home from another tab shouldn't refetch
    /// what that tab just loaded. `AuthManager.signOut` clears the view models, so
    /// after a re-sign-in these are genuinely empty and this does fetch.
    /// Sequential rather than `async let`: both view models are main-actor
    /// isolated, so the two loads cannot overlap anyway, and reading `appState`
    /// from inside an implicitly-async closure needs an extra actor hop.
    private func loadSummaryData() async {
        if appState.packsVM.packs.isEmpty {
            await appState.packsVM.load(context: modelContext)
        }
        if appState.tripsVM.trips.isEmpty {
            await appState.tripsVM.load(context: modelContext)
        }
    }

    private var compactBody: some View {
        List {
            // Searching shows only matches, the way Settings does; leaving the
            // dashboard up put the no-results message on top of its cards.
            if !isSearching {
                Section {
                    headerSection
                        .listRowInsets(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16))
                }
                .listRowBackground(Color.clear)
            }

            ForEach(filteredActionGroups) { group in
                Section(group.title) {
                    ForEach(group.actions) { action in
                        HomeActionRow(action: action)
                    }
                }
            }
        }
        .platformGroupedListStyle()
        .scrollContentBackground(.hidden)
        .navigationTitle("Home")
        .searchable(text: $homeSearchText, prompt: "Search PackRat")
        .overlay {
            if isSearching && filteredActionGroups.isEmpty {
                ContentUnavailableView.search(text: homeSearchText)
            }
        }
        .homeSheets(
            showingOfflineMaps: .constant(false)
        )
        .navigationDestination(isPresented: $showingSeasonSuggestions) {
            SeasonSuggestionsView()
        }
        #if os(iOS)
        // Pushed like the rest of Home's rows on iPhone, so it gets a Back
        // button and its own sheets present normally.
        .navigationDestination(isPresented: $showingOfflineMaps) {
            OfflineMapsView()
        }
        #endif
    }

    private var regularBody: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if !isSearching {
                    headerSection
                }
                actionsSection
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle("Home")
        .searchable(text: $homeSearchText, prompt: "Search PackRat")
        .overlay {
            if isSearching && filteredActionGroups.isEmpty {
                ContentUnavailableView.search(text: homeSearchText)
            }
        }
        .homeSheets(
            showingOfflineMaps: $showingOfflineMaps
        )
        // Pushed, not a sheet: its results drill into each suggestion.
        .navigationDestination(isPresented: $showingSeasonSuggestions) {
            SeasonSuggestionsView()
        }
    }

    /// Feeds the greeting's stats line once Trip Stats is on and a trip has
    /// finished; before that the screen it opens has nothing to show.
    private var tripStats: TripStats? {
        guard NavItem.tripStats.isFeatureEnabled else { return nil }
        let stats = TripStats(trips: appState.tripsVM.trips, packs: appState.packsVM.packs)
        return stats.isEmpty ? nil : stats
    }

    // MARK: - Header

    private var headerSection: some View {
        HStack(alignment: .center, spacing: 12) {
            if authManager.currentUser == nil {
                ZStack {
                    Circle()
                        .fill(.tint.opacity(0.12))
                    Image(systemName: "person.crop.circle.fill")
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(.tint)
                        .symbolRenderingMode(.hierarchical)
                }
                .frame(width: 44, height: 44)
            } else {
                AvatarView(
                    url: authManager.currentUser?.avatarUrl,
                    fallbackText: authManager.currentUser?.initials ?? "",
                    size: 44
                )
            }

            VStack(alignment: .leading, spacing: 4) {
                Text(firstName.isEmpty ? greeting : "\(greeting), \(firstName)")
                    .font(.title2.bold())
                    .lineLimit(2)
                    .minimumScaleFactor(0.86)
                    .accessibilityIdentifier("home_greeting")
                greetingSubtitle
            }

            Spacer(minLength: 0)
        }
        .padding(.top, 8)
    }

    // MARK: - Stats line

    /// "4 trips this year · 61 mi", opening Trip Stats. This year once it has a
    /// trip, otherwise every trip so far; the plain subtitle until a trip has
    /// finished or while Trip Stats is closed to the user.
    @ViewBuilder
    private var greetingSubtitle: some View {
        if let statsLine {
            Button { appState.navItem = .tripStats } label: {
                HStack(spacing: 2) {
                    Text(statsLine)
                        .lineLimit(1)
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                }
                .font(.subheadline)
                .foregroundStyle(Color.accentColor)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Trip Stats: \(statsLine)")
            .accessibilityIdentifier("home_stats_line")
        } else {
            Text("Here's your outdoor dashboard.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(2)
        }
    }

    private var statsLine: String? {
        guard let tripStats else { return nil }
        let thisYear = tripStats.thisYear.trips > 0
        let totals = thisYear ? tripStats.thisYear : tripStats.totals
        let trips = "\(totals.trips) trip\(totals.trips == 1 ? "" : "s")"
        let summary = thisYear ? "\(trips) this year" : "\(trips) so far"
        guard let distance = totals.distance, distance > 0 else { return summary }
        return "\(summary) · \(TripDistanceUnit(speedUnit: speedUnit).formatDistance(distance))"
    }

    // MARK: - Actions

    @ViewBuilder
    private var actionsSection: some View {
        if horizontalSizeClass == .compact {
            VStack(alignment: .leading, spacing: 18) {
                ForEach(filteredActionGroups) { group in
                    HomeActionSection(title: group.title, actions: group.actions)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 18) {
                ForEach(filteredActionGroups) { group in
                    HomeActionSection(title: group.title, actions: group.actions)
                }
            }
        }
    }

    /// The same three groups, rows and order as Android Home. A row appears
    /// only for a feature that is open to the user.
    private var actionGroups: [HomeActionGroup] {
        [
            HomeActionGroup(title: "Plan", actions: planActions),
            HomeActionGroup(title: "Organize", actions: organizeActions),
            HomeActionGroup(title: "Explore", actions: exploreActions),
        ].filter { !$0.actions.isEmpty }
    }

    private var isSearching: Bool {
        !homeSearchText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var filteredActionGroups: [HomeActionGroup] {
        let query = homeSearchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !query.isEmpty else { return actionGroups }

        return actionGroups.compactMap { group in
            let actions = group.actions.filter { action in
                action.title.lowercased().contains(query)
                    || action.subtitle.lowercased().contains(query)
            }
            return actions.isEmpty ? nil : HomeActionGroup(title: group.title, actions: actions)
        }
    }

    private var planActions: [HomeAction] {
        var actions = [
            HomeAction(title: "Trips", subtitle: upcomingTripsSubtitle, symbol: "map.fill", color: .green) { appState.navItem = .trips },
            HomeAction(
                title: "Weather",
                subtitle: "Forecasts & alerts",
                symbol: "cloud.sun.fill",
                color: .cyan,
                showsAlertBadge: authManager.isAuthenticated && appState.weatherVM.hasAnyUnseenAlert
            ) { appState.navItem = .weather },
        ]

        if FeatureFlagStore.shared.isEnabled("enableTrailConditions") {
            actions.append(HomeAction(title: "Trail Conditions", subtitle: "Community reports", symbol: "figure.hiking", color: .red) { appState.navItem = .trailConditions })
        }

        actions.append(HomeAction(title: "Season Suggestions", subtitle: "AI-powered packing tips", symbol: "leaf.fill", color: .mint) { showingSeasonSuggestions = true })

        #if os(iOS)
        if OfflineMapStore.isEnabled {
            actions.append(HomeAction(title: "Offline Maps", subtitle: offlineMapsSubtitle, symbol: "arrow.down.circle.fill", color: Color(red: 0.2, green: 0.5, blue: 0.3)) {
                showingOfflineMaps = true
            })
        }
        #endif

        actions.append(HomeAction(title: "AI Assistant", subtitle: "Ask about gear & trips", symbol: "bubble.left.and.text.bubble.right", color: .purple) {
            if let onOpenAssistant {
                onOpenAssistant()
            } else {
                appState.navItem = .chat
            }
        })

        return actions
    }

    private var organizeActions: [HomeAction] {
        var actions = [
            HomeAction(
                title: "My Packs",
                subtitle: appState.packsVM.packs.isEmpty ? "No packs yet" : "\(appState.packsVM.packs.count) pack\(appState.packsVM.packs.count == 1 ? "" : "s")",
                symbol: "backpack.fill",
                color: .blue
            ) { appState.navItem = .packs },
            HomeAction(
                title: "Pack Templates",
                subtitle: "\(appState.templatesVM.templates.count) template\(appState.templatesVM.templates.count == 1 ? "" : "s")",
                symbol: "doc.on.doc.fill",
                color: .indigo
            ) { appState.navItem = .templates },
        ]

        if FeatureFlagStore.shared.isEnabled("enableGearInventory") {
            actions.append(HomeAction(title: "Gear Inventory", subtitle: inventorySubtitle, symbol: "shippingbox.fill", color: .orange) { appState.navItem = .gearInventory })
        }

        if FeatureFlagStore.shared.isEnabled("enableShoppingList") {
            actions.append(HomeAction(title: "Shopping List", subtitle: "Gear to buy", symbol: "cart.fill", color: .pink) { appState.navItem = .shoppingList })
        }

        if NavItem.sharedPacks.isFeatureEnabled {
            actions.append(HomeAction(title: "Shared Packs", subtitle: "Plan gear with friends", symbol: "person.2.fill", color: .teal) { appState.navItem = .sharedPacks })
        }

        return actions
    }

    private var exploreActions: [HomeAction] {
        var actions = [
            HomeAction(title: "Guides", subtitle: "Gear & packing articles", symbol: "book.fill", color: .brown) { appState.navItem = .guides },
            HomeAction(title: "Catalog", subtitle: "Browse gear database", symbol: "magnifyingglass", color: .gray) { appState.navItem = .catalog },
        ]

        if FeatureFlagStore.shared.isEnabled("enableFeed") {
            actions.append(HomeAction(title: "Community Feed", subtitle: "Posts & trip reports", symbol: "newspaper.fill", color: .teal) { appState.navItem = .feed })
        }

        if FeatureFlagStore.shared.isEnabled("enableWildlifeIdentification") {
            actions.append(HomeAction(title: "Wildlife ID", subtitle: "Identify animals & plants", symbol: "pawprint.fill", color: Color(red: 0.5, green: 0.3, blue: 0.1)) {
                appState.navItem = .wildlife
            })
        }

        return actions
    }

    private var upcomingTripsSubtitle: String {
        let upcoming = appState.tripsVM.trips.filter { trip in
            guard let startStr = trip.startDate, let date = startStr.toDate() else { return false }
            return date > Date()
        }
        if upcoming.isEmpty { return "No upcoming trips" }
        return "\(upcoming.count) upcoming"
    }

    #if os(iOS)
    private var offlineMapsSubtitle: String {
        let count = OfflineMapStore.shared.areas.count
        return count == 0 ? "Maps for no signal" : "\(count) saved map\(count == 1 ? "" : "s")"
    }
    #endif

    private var inventorySubtitle: String {
        guard appState.gearVM.hasLoaded else { return "Everything you own" }
        let count = GearInventoryLogic.summary(of: appState.gearVM.items).count
        return count == 0 ? "No items yet" : "\(count) item\(count == 1 ? "" : "s")"
    }
}

// MARK: - Tile Card

struct HomeActionGroup: Identifiable {
    let title: String
    let actions: [HomeAction]

    var id: String { title }
}

struct HomeAction: Identifiable {
    let title: String
    let subtitle: String
    let symbol: String
    let color: Color
    /// Draws an unread marker on the tile. The dashboard is where a user
    /// starts, so something that arrived while they were away has to be
    /// visible before they have chosen where to go.
    var showsAlertBadge = false
    let action: () -> Void

    var id: String { title }
}

private struct HomeActionSection: View {
    let title: String
    let actions: [HomeAction]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.headline)
                .padding(.horizontal, 2)

            VStack(spacing: 0) {
                ForEach(Array(actions.enumerated()), id: \.element.id) { index, action in
                    HomeActionRow(action: action)
                    if index < actions.count - 1 {
                        Divider()
                            .padding(.leading, 56)
                    }
                }
            }
            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(.separator.opacity(0.45), lineWidth: 0.5)
            )
        }
    }
}

private struct HomeActionRow: View {
    let action: HomeAction

    var body: some View {
        Button(action: action.action) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .fill(action.color.gradient)
                    .frame(width: 28, height: 28)
                    .overlay {
                        Image(systemName: action.symbol)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(.white)
                            .symbolRenderingMode(.hierarchical)
                    }

                VStack(alignment: .leading, spacing: 2) {
                    Text(action.title)
                        .font(.body)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(action.subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                .layoutPriority(1)

                Spacer(minLength: 8)

                // A dot rather than a count: the dashboard's job is to say
                // "there is something here", and the number only means
                // anything once you are on the screen itself. It sits at the
                // trailing edge beside the chevron, where the eye already
                // travels to find the row's affordance — on the icon it read
                // as part of the icon's own artwork.
                if action.showsAlertBadge {
                    Circle()
                        .fill(Color.alertRed)
                        .frame(width: 9, height: 9)
                        .accessibilityHidden(true)
                }

                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .contentShape(Rectangle())
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("home_action_\(action.title.accessibilityIdentifierFragment)")
        .accessibilityValue(action.showsAlertBadge ? "New alert" : "")
    }
}

private extension String {
    var accessibilityIdentifierFragment: String {
        lowercased()
            .filter { $0.isLetter || $0.isNumber }
    }
}

private extension View {
    @ViewBuilder
    func platformGroupedListStyle() -> some View {
        #if os(iOS)
        self.listStyle(.insetGrouped)
        #else
        self.listStyle(.inset)
        #endif
    }

    func homeSheets(
        showingOfflineMaps: Binding<Bool>
    ) -> some View {
        self
            #if os(iOS)
            .sheet(isPresented: showingOfflineMaps) {
                NavigationStack {
                    OfflineMapsView()
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Done") { showingOfflineMaps.wrappedValue = false }
                            }
                        }
                }
            }
            #endif
    }
}
