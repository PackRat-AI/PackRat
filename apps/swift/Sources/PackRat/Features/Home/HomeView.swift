import SwiftData
import SwiftUI

struct HomeView: View {
    var onOpenAssistant: (() -> Void)?

    @Environment(AppState.self) private var appState
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var showingSeasonSuggestions = false
    @State private var showingShoppingList = false
    @State private var showingOfflineMaps = false
    @State private var homeSearchText = ""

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

                Section {
                    summarySection
                        .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
                }
                .listRowBackground(Color.clear)
            }

            if !isSearching, let tripStats {
                Section {
                    Button { appState.navItem = .tripStats } label: {
                        TripStatsTeaser(stats: tripStats)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("home_trip_stats_card")
                }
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
            showingShoppingList: $showingShoppingList,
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
                    summarySection
                }
                if !isSearching, let tripStats {
                    Button { appState.navItem = .tripStats } label: {
                        TripStatsTeaser(stats: tripStats)
                            .padding(14)
                            .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("home_trip_stats_card")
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
            showingShoppingList: $showingShoppingList,
            showingOfflineMaps: $showingOfflineMaps
        )
        // Pushed, not a sheet: its results drill into each suggestion.
        .navigationDestination(isPresented: $showingSeasonSuggestions) {
            SeasonSuggestionsView()
        }
    }

    /// Trip Stats teaser, shown once the feature is on and a trip has
    /// finished — before that the screen it opens has nothing to show.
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
                Text("Here's your outdoor dashboard")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }

            Spacer(minLength: 0)
        }
        .padding(.top, 8)
    }

    // MARK: - Summary

    private var summarySection: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 12) {
                ZStack {
                    Circle()
                        .fill(Color.accentColor.opacity(0.14))
                        .frame(width: 52, height: 52)

                    Image(systemName: summarySymbol)
                        .font(.system(size: 24, weight: .semibold))
                        .foregroundStyle(Color.accentColor)
                }

                VStack(alignment: .leading, spacing: 5) {
                    Text(summaryTitle)
                        .font(.headline)
                        .foregroundStyle(.primary)
                        .lineLimit(2)
                    Text(summarySubtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .layoutPriority(1)

                Spacer(minLength: 0)
            }

            statsRow

            HStack(spacing: 10) {
                SummaryActionButton(title: primarySummaryActionTitle, symbol: primarySummaryActionSymbol, isProminent: true) {
                    appState.navItem = primarySummaryDestination
                    // "Start Pack" promises a new pack, so open the create sheet
                    // rather than dropping the user on an empty list to find the
                    // button again.
                    if appState.packsVM.packs.isEmpty {
                        appState.isPackCreationRequested = true
                    }
                }

                SummaryActionButton(title: "Search", symbol: "magnifyingglass") {
                    appState.isGlobalSearchPresented = true
                }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(.regularMaterial)
        }
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(.separator.opacity(0.35), lineWidth: 0.5)
        }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var summarySymbol: String {
        if appState.packsVM.packs.isEmpty { return "backpack" }
        if appState.tripsVM.trips.isEmpty { return "map" }
        return "checkmark.seal.fill"
    }

    private var summaryTitle: String {
        if appState.packsVM.packs.isEmpty { return "Start with a pack" }
        if appState.tripsVM.trips.isEmpty { return "Plan the next route" }
        return "Ready for the trail"
    }

    private var summarySubtitle: String {
        if appState.packsVM.packs.isEmpty {
            return "Create a packing list, add gear, and keep the essentials close."
        }
        if appState.tripsVM.trips.isEmpty {
            return "Turn your gear into a trip plan with weather, conditions, and notes."
        }
        return "Your packs, trips, and trail context are organized in one place."
    }

    private var primarySummaryActionTitle: String {
        if appState.packsVM.packs.isEmpty { return "Start Pack" }
        if appState.tripsVM.trips.isEmpty { return "Trips" }
        return "Open Packs"
    }

    private var primarySummaryActionSymbol: String {
        if appState.packsVM.packs.isEmpty { return "plus" }
        if appState.tripsVM.trips.isEmpty { return "map" }
        return "backpack.fill"
    }

    private var primarySummaryDestination: NavItem {
        if appState.tripsVM.trips.isEmpty && !appState.packsVM.packs.isEmpty { return .trips }
        return .packs
    }

    // MARK: - Stats Row

    private var statsRow: some View {
        HStack(spacing: 12) {
            statChip(
                value: "\(appState.packsVM.packs.count)",
                label: appState.packsVM.packs.count == 1 ? "Pack" : "Packs",
                symbol: "backpack.fill"
            )
            statChip(
                value: "\(appState.tripsVM.trips.count)",
                label: appState.tripsVM.trips.count == 1 ? "Trip" : "Trips",
                symbol: "map.fill"
            )
            let totalItems = appState.packsVM.packs.flatMap { $0.activeItems }.count
            statChip(
                value: "\(totalItems)",
                label: totalItems == 1 ? "Item" : "Items",
                symbol: "archivebox.fill"
            )
        }
    }

    private func statChip(value: String, label: String, symbol: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Image(systemName: symbol)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color.accentColor)

            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value)
                    .font(.headline.weight(.semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(label)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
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

    private var actionGroups: [HomeActionGroup] {
        [
            HomeActionGroup(title: "Plan", actions: Array(homeActions.prefix(4))),
            HomeActionGroup(title: "Organize", actions: Array(homeActions.dropFirst(4).prefix(4))),
            HomeActionGroup(title: "Explore", actions: Array(homeActions.dropFirst(8))),
        ]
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

    private var homeActions: [HomeAction] {
        var actions = [
            HomeAction(
                title: "My Packs",
                subtitle: appState.packsVM.packs.isEmpty ? "No packs yet" : "\(appState.packsVM.packs.count) pack\(appState.packsVM.packs.count == 1 ? "" : "s")",
                symbol: "backpack.fill",
                color: .blue
            ) { appState.navItem = .packs },
            HomeAction(
                title: "Weather",
                subtitle: "Forecasts & alerts",
                symbol: "cloud.sun.fill",
                color: .cyan,
                showsAlertBadge: authManager.isAuthenticated && appState.weatherVM.hasAnyUnseenAlert
            ) { appState.navItem = .weather },
            HomeAction(title: "Trips", subtitle: upcomingTripsSubtitle, symbol: "map.fill", color: .green) { appState.navItem = .trips },
            HomeAction(title: "AI Assistant", subtitle: "Ask about gear & trips", symbol: "bubble.left.and.text.bubble.right", color: .purple) {
                if let onOpenAssistant {
                    onOpenAssistant()
                } else {
                    appState.navItem = .chat
                }
            },
            HomeAction(title: "Gear Inventory", subtitle: inventorySubtitle, symbol: "shippingbox.fill", color: .orange) { appState.navItem = .gearInventory },
            HomeAction(title: "Season Suggestions", subtitle: "AI-powered packing tips", symbol: "leaf.fill", color: .mint) { showingSeasonSuggestions = true },
            HomeAction(
                title: "Pack Templates",
                subtitle: "\(appState.templatesVM.templates.count) template\(appState.templatesVM.templates.count == 1 ? "" : "s")",
                symbol: "doc.on.doc.fill",
                color: .indigo
            ) { appState.navItem = .templates },
            HomeAction(title: "Guides", subtitle: "Gear & packing articles", symbol: "book.fill", color: .brown) { appState.navItem = .guides },
            HomeAction(title: "Catalog", subtitle: "Browse gear database", symbol: "magnifyingglass", color: .gray) { appState.navItem = .catalog },
        ]

        if FeatureFlagStore.shared.isEnabled("enableFeed") {
            actions.append(HomeAction(title: "Community Feed", subtitle: "Posts & trip reports", symbol: "newspaper.fill", color: .teal) { appState.navItem = .feed })
        }

        if FeatureFlagStore.shared.isEnabled("enableTrailConditions") {
            actions.append(HomeAction(title: "Trail Conditions", subtitle: "Community reports", symbol: "figure.hiking", color: .red) { appState.navItem = .trailConditions })
        }

        #if os(iOS)
        if OfflineMapStore.isEnabled {
            actions.append(HomeAction(title: "Offline Maps", subtitle: offlineMapsSubtitle, symbol: "arrow.down.circle.fill", color: Color(red: 0.2, green: 0.5, blue: 0.3)) {
                showingOfflineMaps = true
            })
        }
        #endif

        if FeatureFlagStore.shared.isEnabled("enableShoppingList") {
            actions.append(HomeAction(title: "Shopping List", subtitle: "Gear wishlist", symbol: "cart.fill", color: .pink) { showingShoppingList = true })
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
        let count = appState.packsVM.packs.flatMap { $0.activeItems }.count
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

private struct SummaryActionButton: View {
    let title: String
    let symbol: String
    var isProminent = false
    let action: () -> Void

    var body: some View {
        if isProminent {
            buttonLabel
                .buttonStyle(.borderedProminent)
        } else {
            buttonLabel
                .buttonStyle(.bordered)
        }
    }

    private var buttonLabel: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Image(systemName: symbol)
                Text(title)
                    .lineLimit(1)
                    .minimumScaleFactor(0.82)
            }
            .font(.subheadline.weight(.semibold))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
        }
        .controlSize(.regular)
    }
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
        showingShoppingList: Binding<Bool>,
        showingOfflineMaps: Binding<Bool>
    ) -> some View {
        self
            .sheet(isPresented: showingShoppingList) {
                NavigationStack {
                    ShoppingListView()
                }
            }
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
