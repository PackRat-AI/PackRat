import SwiftData
import SwiftUI

enum NavItem: String, CaseIterable, Identifiable {
    // Order matters: first entries are the primary iPhone tab bar destinations.
    case home, packs, sharedPacks, trips, weather, chat
    case catalog, templates, trailConditions, feed
    case guides, gearInventory, shoppingList, wildlife, tripStats

    var id: String { rawValue }
    var label: String {
        switch self {
        case .home:          return "Home"
        case .packs:         return "Packs"
        case .sharedPacks:   return "Shared Packs"
        case .trips:         return "Trips"
        case .weather:       return "Weather"
        case .chat:          return "Assistant"
        case .catalog:       return "Catalog"
        case .templates:     return "Templates"
        case .trailConditions: return "Trail Conditions"
        case .feed:          return "Feed"
        case .guides:        return "Guides"
        case .gearInventory: return "Gear Inventory"
        case .shoppingList:  return "Shopping List"
        case .wildlife:      return "Wildlife"
        case .tripStats:     return "Trip Stats"
        }
    }
    var symbol: String {
        switch self {
        case .home:          return "house"
        case .packs:         return "backpack"
        case .sharedPacks:   return "person.2"
        case .trips:         return "map"
        case .weather:       return "cloud.sun"
        case .chat:          return "bubble.left.and.text.bubble.right"
        case .catalog:       return "magnifyingglass"
        case .templates:     return "doc.on.doc"
        case .trailConditions: return "figure.hiking"
        case .feed:          return "newspaper"
        case .guides:        return "book"
        case .gearInventory: return "shippingbox"
        case .shoppingList:  return "cart"
        case .wildlife:      return "pawprint"
        case .tripStats:     return "chart.bar.xaxis"
        }
    }

    var hasListDetail: Bool {
        switch self {
        case .packs, .trips, .templates, .trailConditions: return true
        default: return false
        }
    }

    /// Whether this destination's feature flag is on.
    ///
    /// Reads `FeatureFlagStore`, not the generated `AppFeatureFlags` constants,
    /// so a flag flipped in the admin panel takes effect on the next fetch
    /// rather than waiting for a rebuild and release. The store is seeded with
    /// those same constants, so a cold start still renders exactly the shipped
    /// defaults. This is the parity Expo already had via `useFeatureFlags`.
    @MainActor
    var isFeatureEnabled: Bool {
        switch self {
        case .trips: return FeatureFlagStore.shared.isEnabled("enableTrips")
        case .templates: return FeatureFlagStore.shared.isEnabled("enablePackTemplates")
        case .trailConditions: return FeatureFlagStore.shared.isEnabled("enableTrailConditions")
        case .feed: return FeatureFlagStore.shared.isEnabled("enableFeed")
        case .wildlife: return FeatureFlagStore.shared.isEnabled("enableWildlifeIdentification")
        case .tripStats: return FeatureFlagStore.shared.isEnabled("enableTripStats")
        case .gearInventory: return FeatureFlagStore.shared.isEnabled("enableGearInventory")
        case .shoppingList: return FeatureFlagStore.shared.isEnabled("enableShoppingList")
        case .sharedPacks: return SharedPacksStore.isAvailable
        default: return true
        }
    }
}

#if os(iOS)
private enum PhoneTab: Hashable {
    case home
    case packs
    case trips
    case chat
    case profile

    init?(navItem: NavItem) {
        switch navItem {
        case .home: self = .home
        case .packs: self = .packs
        case .trips: self = .trips
        case .chat: self = .chat
        default: return nil
        }
    }

    /// The `NavItem` this tab maps to, or `nil` for tabs (like `.profile`)
    /// that are not `NavItem` destinations and manage their own content.
    var navItem: NavItem? {
        switch self {
        case .home: return .home
        case .packs: return .packs
        case .trips: return .trips
        case .chat: return .chat
        case .profile: return nil
        }
    }
}
#endif

/// Owns one `AppState` per window. A `@State` default value is evaluated every
/// time SwiftUI re-creates the view struct, so `@State var appState = AppState()`
/// built a throwaway `AppState` on every parent update, and each one's view
/// models started their launch fetches. On the Mac that flooded the API with
/// forecast requests and starved everything else (#3013). Creating it once,
/// on first appearance, keeps construction to one per window.
///
/// The `AppState` also belongs to one account. Signing in as someone else from
/// the re-auth sheet swaps the account without leaving this view, so its view
/// models would keep showing the previous account's packs and trips until each
/// screen reloaded. A new account gets a fresh `AppState`; renewing the same
/// account's sign-in keeps the current one.
struct AppNavigation: View {
    @Environment(AuthManager.self) private var authManager
    @State private var appState: AppState?
    @State private var appStateOwner: String?

    var body: some View {
        if let appState {
            AppNavigationContent(appState: appState)
                .id(ObjectIdentifier(appState))
                .onChange(of: authManager.currentUser?.id) { _, newOwner in
                    guard let newOwner, newOwner != appStateOwner else { return }
                    appStateOwner = newOwner
                    self.appState = AppState()
                }
        } else {
            Color.clear.onAppear {
                appStateOwner = authManager.currentUser?.id
                appState = AppState()
            }
        }
    }
}

private struct AppNavigationContent: View {
    @Environment(AuthManager.self) private var authManager
    let appState: AppState

    init(appState: AppState) {
        self.appState = appState
    }
    @State private var isProfilePresented = false

    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var phoneTab: PhoneTab = .home
    @State private var phoneHomePath: [NavItem] = []
    #endif

    #if os(iOS) || os(macOS)
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.modelContext) private var modelContext
    // Count, not the rows themselves — the Weather tab badge only needs
    // "how many watched locations currently have an active alert."
    @Query(filter: #Predicate<CachedWeatherAlertState> { $0.hasActiveAlert })
    private var activeAlertStates: [CachedWeatherAlertState]
    /// Unseen alerts across saved locations, plus any push-learned state in
    /// the SwiftData cache for a location the user has not saved locally.
    /// The badge counts *unseen* rather than *active*: an alert the user has
    /// already opened still exists, but no longer needs to shout.
    /// Zero when signed out: Weather is sign-in only, so any cached state is
    /// left over from an earlier session and points at nothing to open.
    private var activeWeatherAlertCount: Int {
        guard authManager.isAuthenticated else { return 0 }
        let unseenSaved = appState.weatherVM.savedLocations
            .filter { appState.weatherVM.hasUnseenAlert(locationId: $0.id) }
            .map(\.id)
        let savedIds = Set(appState.weatherVM.savedLocations.map(\.id))
        let cachedOnly = activeAlertStates
            .filter { $0.isStillActive && !savedIds.contains($0.weatherLocationId) }
            .map(\.weatherLocationId)
        return Set(unseenSaved).union(cachedOnly).count
    }

    /// Changes whenever a trip's reminders would: added, removed, re-dated,
    /// re-linked to another pack, Before-you-go list changed, or switched off.
    private var tripReminderSignature: [String] {
        let settings = TripReminderSettings.shared
        return ["enabled|\(settings.isEnabled)"] + appState.tripsVM.trips.map {
            let open = TripReminderPlanner.openChecklistTitles($0).joined(separator: ",")
            let place = TripConditions.sourceKey(for: $0)
            return "\($0.id)|\(place)|\($0.packId ?? "")|\($0.name)|\(open)|\(settings.isMuted($0.id))"
        }
    }

    private var tripsInProgressSignature: [String] {
        appState.tripsVM.trips.filter { $0.lifecycle == .inProgress && !$0.deleted }.map(\.id)
    }

    private func syncTripReminders() {
        Task {
            // Throttled per trip, so a sync on every foreground costs nothing
            // until a forecast is an hour old.
            await TripConditionsStore.shared.refresh(trips: appState.tripsVM.trips)
            // Read after the refresh so the trips scheduled are the newest ones,
            // whichever of two overlapping syncs reaches the scheduler last.
            await TripReminderScheduler.sync(trips: appState.tripsVM.trips, packs: appState.packsVM.packs)
        }
    }
    #endif

    var body: some View {
        navigationBody
            .signOutConfirmation()
            .onOpenURL { url in
                appState.apply(DeepLink.parse(url))
            }
            // A guest's packs and trips just joined this account; show them
            // from the cache now rather than after the upload round-trips.
            .onReceive(NotificationCenter.default.publisher(for: .accountDataChanged)) { _ in
                Task {
                    appState.packsVM.isCacheLoaded = false
                    appState.tripsVM.isCacheLoaded = false
                    await appState.packsVM.load(context: modelContext)
                    await appState.tripsVM.load(context: modelContext)
                }
            }
            .modifier(PostLinkPresenter(appState: appState))
            .modifier(PackLinkPresenter(appState: appState))
            #if os(iOS) || os(macOS)
            // The alert badge has to be right before the user has been
            // anywhere — its whole job is to catch a hazard whose push was
            // missed. Checking here, at the navigation root, means it is
            // populated on launch instead of only after a visit to Weather.
            .task { await appState.weatherVM.refreshAlertBadgeState() }
            .onChange(of: scenePhase) { _, phase in
                // Rescheduling on background as well as foreground means the
                // reminders carry the packing progress the user just made.
                if phase == .active || phase == .background { syncTripReminders() }
                #if os(iOS)
                if phase == .background { TripConditionsBackgroundRefresh.schedule() }
                #endif
                guard phase == .active else { return }
                Task { await appState.weatherVM.refreshAlertBadgeState() }
            }
            .task { syncTripReminders() }
            .onChange(of: tripReminderSignature) { _, _ in syncTripReminders() }
            #endif
            #if os(macOS)
            // A Mac window keeps scenePhase active while another app is in
            // front, so the hooks above never see the user come back. Coming
            // back to the app is the Mac's foreground; a long-open app gets
            // its forecasts from the repeating background refresh.
            .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                syncTripReminders()
                Task { await appState.weatherVM.refreshAlertBadgeState() }
            }
            .task { TripConditionsBackgroundRefresh.startMacSchedule() }
            #endif
            #if os(iOS)
            // Map downloads cut off when the app was closed pick up where
            // they stopped.
            .task { if OfflineMapStore.isEnabled { OfflineMapStore.shared.resumeIncomplete() } }
            // Siri and spoken safety alerts reach the trips from here, with no trip page open.
            .task(id: tripsInProgressSignature) {
                VoiceCommandHost.shared.attach(appState, modelContext: modelContext)
                TripSafetyAnnouncer.shared.sync()
            }
            #endif
            .onReceive(NotificationCenter.default.publisher(for: .pushNotificationTapped)) { _ in
                applyPendingPushRoute()
            }
            // A tap that arrived before this window was up waits in the router.
            .task { applyPendingPushRoute() }
            #if os(macOS)
            // Mounted only once signed in, so the token goes up with a session,
            // after launch and again after every sign-in.
            .task { await PushRegistrationService.refreshRegistrationIfAuthorized() }
            #endif
    }

    private func applyPendingPushRoute() {
        switch PushNotificationRouter.takePendingRoute() {
        case .deepLink(let link):
            if case .trip = link { appState.pendingTrailReport = nil }
            appState.apply(link)
        case .trailReport(let tripId, let reportId):
            appState.pendingTrailReport = (tripId, reportId)
            appState.apply(.trip(id: tripId))
        case nil:
            break
        }
    }

    /// Connectivity and sync state are reported in Settings rather than in the
    /// navigation chrome. A persistent banner sat on top of the toolbar (#2723),
    /// and offline is informational rather than actionable while writes are
    /// durably queued — Apple's guidance is to show cached data with a
    /// non-intrusive indicator instead of interrupting.
    @ViewBuilder
    private var navigationBody: some View {
        #if os(iOS)
        if horizontalSizeClass == .compact {
            phoneLayout
        } else {
            splitLayout
        }
        #else
        splitLayout
        #endif
    }

    // MARK: - Mac / iPad: 3-column split

    private var splitLayout: some View {
        @Bindable var state = appState

        return splitNavigation
        .environment(appState)
        #if os(macOS)
        .navigationSplitViewStyle(.balanced)
        // The main window shows pack data in the Packs list/detail and in a
        // Trip's Pack section, either of which a standalone Pack or Trip
        // window may edit while this one is open (#2667).
        .adoptsPackRevisions(into: appState.packsVM)
        #endif
        .sheet(isPresented: $state.isGlobalSearchPresented) {
            GlobalSearchView()
                .environment(appState)
        }
        // The sidebar column has no stack to push into, so Profile opens as a sheet.
        .sheet(isPresented: $isProfilePresented) {
            NavigationStack {
                ProfileView()
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { isProfilePresented = false }
                        }
                    }
            }
            .environment(appState)
            #if os(macOS)
            .frame(minWidth: 480, idealWidth: 540, minHeight: 560, idealHeight: 680)
            #endif
        }
        #if os(iOS)
        // On Mac the View menu's Search… owns ⌘F.
        .background {
            Button("") { state.isGlobalSearchPresented.toggle() }
                .keyboardShortcut("f", modifiers: .command)
                .frame(width: 0, height: 0)
                .hidden()
        }
        #endif
        .focusedSceneValue(\.globalSearchAction, $state.isGlobalSearchPresented)
        #if os(iOS)
        .watchCompanionSync(appState)
        #endif
        .accessibilityIdentifier("app_navigation")
    }

    @ViewBuilder
    private var splitNavigation: some View {
        if appState.navItem.hasListDetail {
            NavigationSplitView {
                sidebar
            } content: {
                listColumn
            } detail: {
                detailColumn
            }
        } else {
            // A fresh split view per section, so a page pushed in one section
            // (Feed's Tagged, say) doesn't sit on top of the next one. On a Mac
            // the detail column keeps its pushed page through an id change on
            // its content, so the id has to sit on the split view itself.
            NavigationSplitView {
                sidebar
            } detail: {
                primaryColumn
            }
            .id(appState.navItem)
        }
    }

    private var sidebar: some View {
        @Bindable var state = appState
        // Trip Stats leaves the sidebar once the user turns it off; Settings turns it back on.
        let items = NavItem.allCases.filter { $0.isFeatureEnabled }
        return List {
            ForEach(items) { item in
                Button {
                    state.navItem = item
                } label: {
                    Label(item.label, systemImage: item.symbol)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("nav_\(item.rawValue)")
                .badge(item == .weather ? activeWeatherAlertCount : 0)
                .listRowBackground(state.navItem == item ? Color.accentColor.opacity(0.16) : Color.clear)
            }
            #if os(macOS)
            // Gear dragged out of the inventory table drops onto a pack here.
            if appState.navItem == .gearInventory {
                SidebarPackDropSection(appState: appState)
            }
            #endif
        }
        .accessibilityIdentifier("app_sidebar")
        .navigationTitle("PackRat")
        #if os(macOS)
        // Wide enough that the account footer shows the name, the email and the
        // "Sign in to sync" warning in full.
        .navigationSplitViewColumnWidth(min: 230, ideal: 250)
        #endif
        .safeAreaInset(edge: .bottom) {
            userFooter
        }
    }

    @ViewBuilder
    private var listColumn: some View {
        // Its own stack so the list's links (Recent, Official templates) can push.
        NavigationStack { listColumnContent }
            #if os(macOS)
            // The default leaves the middle column too narrow for template
            // names and the Official shelf; give it room for a readable row.
            .navigationSplitViewColumnWidth(min: 300, ideal: 340, max: 480)
            #endif
    }

    @ViewBuilder
    private var listColumnContent: some View {
        @Bindable var state = appState

        switch appState.navItem {
        case .packs:
            PacksListView(viewModel: appState.packsVM, selectedId: $state.selectedPackId)
        case .trips:
            TripsListView(viewModel: appState.tripsVM, selectedId: $state.selectedTripId)
        case .templates:
            PackTemplatesListView(
                viewModel: appState.templatesVM,
                selectedId: $state.selectedTemplateId,
                packsVM: appState.packsVM,
                showsGuestLimitInList: false
            )
        case .trailConditions:
            TrailConditionsListView(
                viewModel: appState.trailConditionsVM,
                selectedId: $state.selectedReportId,
                showsGuestLimitInList: false
            )
        default:
            EmptyView()
        }
    }

    @ViewBuilder
    private var primaryColumn: some View {
        switch appState.navItem {
        case .home:
            NavigationStack { HomeView().environment(appState) }
        case .weather:
            // Its own stack so a location pushes its forecast in the column;
            // without one the forecast's navigation destination never fires.
            NavigationStack { WeatherView(viewModel: appState.weatherVM) }
        case .catalog:
            // Its own stack so catalog items push a detail screen in the column.
            NavigationStack { CatalogView().environment(appState) }
        case .chat:
            ChatView(viewModel: appState.chatVM)
        case .feed:
            // Its own stack so Saved, Tagged and Feed Settings can push.
            NavigationStack { FeedView(viewModel: appState.feedVM) }
        case .guides:
            // Its own stack so a guide pushes its article in the column.
            NavigationStack { GuidesView() }
        case .gearInventory:
            // Its own stack so an item's packs and catalog page can push.
            NavigationStack { GearInventoryView().environment(appState) }
        case .shoppingList:
            NavigationStack { ShoppingListView().environment(appState) }
        case .sharedPacks:
            // Its own stack so a shared pack pushes its detail in the column.
            NavigationStack { SharedPacksView().environment(appState) }
        case .wildlife:
            // Wildlife ID is the feature carrying a real early-access window,
            // and the server enforces the same gate on /wildlife/identify — so
            // gating the UI here keeps the client from offering something the
            // API will refuse. Matches how Expo wraps a gated screen.
            NavigationStack {
                EarlyAccessGate(featureKey: "wildlife-identification") {
                    WildlifeDestination()
                }
                // Every other section names itself in the toolbar; without a
                // title this column fell back to "PackRat" and the window's
                // toolbar collapsed, pulling the sidebar up under the
                // window controls.
                .navigationTitle(NavItem.wildlife.label)
            }
        case .tripStats:
            // Its own stack so the Parks, Peaks and Trails drill-downs can push.
            NavigationStack { TripStatsView().environment(appState) }
        case .packs, .trips, .templates, .trailConditions:
            EmptyView()
        }
    }

    @ViewBuilder
    private var detailColumn: some View {
        switch appState.navItem {
        case .packs:
            if let id = appState.selectedPackId,
               let pack = appState.packsVM.pack(withId: id) {
                // Its own stack so Weight Analysis and other pack links can push.
                NavigationStack {
                    PackDetailView(pack: pack, viewModel: appState.packsVM)
                }
                .id(id)
            } else {
                placeholder("Select a Pack", symbol: "backpack")
            }
        case .trips:
            if let id = appState.selectedTripId,
               let trip = appState.tripsVM.trips.first(where: { $0.id == id }) {
                // Its own stack so the trip's links (such as Full Forecast)
                // can push; without one their destinations never fire.
                NavigationStack {
                    TripDetailView(trip: trip, viewModel: appState.tripsVM)
                }
                .id(id)
            } else {
                placeholder("Select a Trip", symbol: "map")
            }
        case .templates:
            if !authManager.isAuthenticated {
                GuestLimitedView(
                    "Sign In to Use Templates",
                    subtitle: "Start from a ready-made pack list instead of a blank one, and keep your own for next time. Building packs by hand works without an account.",
                    systemImage: "doc.on.doc"
                )
            } else if let id = appState.selectedTemplateId,
               let t = appState.templatesVM.templates.first(where: { $0.id == id }) {
                NavigationStack {
                    PackTemplateDetailView(template: t, viewModel: appState.templatesVM, packsVM: appState.packsVM)
                }
                .id(id)
            } else {
                placeholder("Select a Template", symbol: "doc.on.doc")
            }
        case .trailConditions:
            if !authManager.isAuthenticated {
                GuestLimitedView(
                    "Sign In for Trail Reports",
                    subtitle: "Read what other hikers found on the trail recently, and add your own. Your packs and trips stay on this device and keep working without an account.",
                    systemImage: "figure.hiking"
                )
            } else if let id = appState.selectedReportId,
               let report = appState.trailConditionsVM.reports.first(where: { $0.id == id }),
               // Gone once flagged, blocked or deleted from the list's menu.
               !TrailReportModeration.shared.hides(report) {
                // A stack of its own so the report can open its trail page.
                NavigationStack {
                    TrailConditionDetailView(
                        report: report,
                        authorName: appState.trailConditionsVM.authorNames[report.id]
                    )
                }
                .id(report.id)
            } else {
                placeholder("Select a Report", symbol: "figure.hiking")
            }
        default:
            Color.clear
        }
    }

    private func placeholder(_ title: String, symbol: String) -> some View {
        UnavailableStateView(title: title, systemImage: symbol)
    }

    // MARK: - iPhone: tab layout

    #if os(iOS)
    private var phoneLayout: some View {
        @Bindable var state = appState

        return TabView(selection: $phoneTab) {
            NavigationStack(path: $phoneHomePath) {
                HomeView {
                    phoneHomePath.append(.chat)
                }
                .environment(appState)
                    .navigationTitle(NavItem.home.label)
                    .navigationDestination(for: NavItem.self) { item in
                        phoneContentView(item)
                            .navigationTitle(item.label)
                    }
            }
            .tabItem { Label(NavItem.home.label, systemImage: NavItem.home.symbol) }
            .tag(PhoneTab.home)

            ForEach(phonePrimaryItems.filter { $0 != .home }) { item in
                NavigationStack {
                    phoneContentView(item)
                        .navigationTitle(item.label)
                }
                .tabItem { Label(item.label, systemImage: item.symbol) }
                .tag(PhoneTab(navItem: item)!)
                .badge(item == .weather ? activeWeatherAlertCount : 0)
            }

            NavigationStack {
                ProfileView()
                    .navigationTitle("Profile")
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) {
                            NavigationLink {
                                PreferencesView()
                            } label: {
                                Label("Settings", systemImage: "gearshape")
                            }
                            .accessibilityIdentifier("profile_settings_button")
                        }
                    }
            }
            .tabItem { Label("Profile", systemImage: "person.circle") }
            .tag(PhoneTab.profile)
        }
        .onChange(of: phoneTab) { _, newTab in
            if let item = newTab.navItem {
                state.navItem = item
            }
        }
        .onChange(of: appState.navItem) { _, item in
            if let tab = PhoneTab(navItem: item) {
                phoneTab = tab
                phoneHomePath.removeAll()
            } else {
                phoneTab = .home
                if phoneHomePath.last != item {
                    phoneHomePath = [item]
                }
            }
        }
        .onChange(of: phoneHomePath) { _, path in
            if let item = path.last {
                if item != .chat {
                    state.navItem = item
                }
            } else if phoneTab == .home {
                state.navItem = .home
            }
        }
        .environment(appState)
        .sheet(isPresented: $state.isGlobalSearchPresented) {
            GlobalSearchView()
                .environment(appState)
        }
        .focusedSceneValue(\.globalSearchAction, $state.isGlobalSearchPresented)
        .watchCompanionSync(appState)
    }

    private var phonePrimaryItems: [NavItem] {
        [.home, .packs, .trips, .chat].filter(\.isFeatureEnabled)
    }

    @ViewBuilder
    private func phoneContentView(_ item: NavItem) -> some View {
        @Bindable var state = appState
        switch item {
        case .home:            HomeView().environment(appState)
        case .packs:           PacksListView(viewModel: appState.packsVM, selectedId: $state.selectedPackId)
        case .trips:           TripsListView(viewModel: appState.tripsVM, selectedId: $state.selectedTripId)
        case .templates:       PackTemplatesListView(viewModel: appState.templatesVM, selectedId: $state.selectedTemplateId, packsVM: appState.packsVM)
        case .trailConditions: TrailConditionsListView(viewModel: appState.trailConditionsVM, selectedId: $state.selectedReportId)
        case .weather:         WeatherView(viewModel: appState.weatherVM)
        case .catalog:         CatalogView().environment(appState)
        case .chat:            ChatView(viewModel: appState.chatVM)
        case .feed:            FeedView(viewModel: appState.feedVM)
        case .guides:          GuidesView()
        case .gearInventory:   GearInventoryView().environment(appState)
        case .shoppingList:    ShoppingListView().environment(appState)
        case .sharedPacks:     SharedPacksView().environment(appState)
        case .wildlife:
            // Same gate as the split-view path above. Both destinations have to
            // wrap it: the phone and the iPad/Mac layouts render the feature
            // through separate switches, so gating only one leaves the other
            // open.
            EarlyAccessGate(featureKey: "wildlife-identification") {
                WildlifeDestination()
            }
        case .tripStats:       TripStatsView().environment(appState)
        }
    }
    #endif

    // MARK: - User Footer

    private var userFooter: some View {
        let displayName = footerDisplayName
        let email = authManager.currentUser?.email ?? ""

        return HStack(spacing: 8) {
            AvatarView(
                url: authManager.currentUser?.avatarUrl,
                fallbackText: authManager.currentUser?.initials ?? "",
                size: 30
            )
            VStack(alignment: .leading, spacing: 1) {
                if let displayName {
                    Text(displayName)
                        .font(.caption.bold())
                        .lineLimit(1)
                    Text(email)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                } else {
                    Text(email)
                        .font(.caption.bold())
                        .lineLimit(1)
                }
                if authManager.isSignInExpired {
                    Button {
                        ReauthCoordinator.shared.present()
                    } label: {
                        Label("Sign in to sync", systemImage: "exclamationmark.circle.fill")
                            .labelStyle(.titleAndIcon)
                            .font(.caption2)
                            .foregroundStyle(.orange)
                            .lineLimit(1)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("sidebar_sign_in_to_sync")
                }
            }
            .help(email)
            Spacer()
            #if os(macOS)
            // An in-app way into Settings, beside the account it configures;
            // ⌘, and the app menu alone were too hidden.
            SettingsLink {
                Image(systemName: "gearshape").foregroundStyle(.secondary)
            }
            .buttonStyle(.plain)
            .help("Settings")
            .accessibilityLabel("Settings")
            .accessibilityIdentifier("sidebar_settings_button")
            #endif
            Menu {
                Button {
                    isProfilePresented = true
                } label: {
                    Label("Profile", systemImage: "person.circle")
                }
                #if os(macOS)
                SettingsLink {
                    Label("Settings…", systemImage: "gearshape")
                }
                #endif
                Divider()
                // A guest has no session to end, so "Sign Out" was a no-op
                // offering to undo something that never happened. Mirror the
                // affordance ProfileView's guest branch already uses, and
                // which the menu-bar command already guards on.
                if authManager.isSignInExpired {
                    Button {
                        ReauthCoordinator.shared.present()
                    } label: {
                        Label("Sign In to Sync", systemImage: "person.crop.circle.badge.checkmark")
                    }
                }
                if authManager.isAuthenticated {
                    Button("Sign Out", role: .destructive) {
                        SignOutConfirmation.shared.request()
                    }
                } else {
                    Button {
                        authManager.signOut()
                    } label: {
                        Label("Sign In or Create Account", systemImage: "person.badge.key")
                    }
                }
            } label: {
                Image(systemName: "ellipsis.circle").foregroundStyle(.secondary)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private var footerDisplayName: String? {
        guard let displayName = authManager.currentUser?.displayName.trimmingCharacters(in: .whitespacesAndNewlines),
              !displayName.isEmpty,
              !displayName.contains("@")
        else { return nil }
        return displayName
    }
}

#if os(iOS)
private extension View {
    func watchCompanionSync(_ appState: AppState) -> some View {
        task {
            WatchCompanionService.shared.activate()
            WatchCompanionService.shared.publishSnapshot(from: appState)
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(15))
                WatchCompanionService.shared.publishSnapshot(from: appState)
            }
        }
        .onChange(of: appState.navItem) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
        .onChange(of: appState.selectedPackId) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
        .onChange(of: appState.selectedTripId) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
        // Push the wrist an alert the moment it lands, and clear it the moment
        // the forecast is opened, rather than waiting for the next tick.
        .onChange(of: appState.weatherVM.watchAlert) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
        // Likewise when the place the complication shows changes or is
        // deleted, so the face never holds a place that is gone.
        .onChange(of: appState.weatherVM.selectedLocation?.id) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
        .onChange(of: appState.weatherVM.forecast?.current?.tempC) { _, _ in
            WatchCompanionService.shared.publishSnapshot(from: appState)
        }
    }
}
#endif
