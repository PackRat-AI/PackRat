import Foundation
import Observation

@Observable
@MainActor
final class AppState {
    // Feature ViewModels — stable references that persist across nav changes
    let packsVM = PacksViewModel()
    let tripsVM = TripsViewModel()
    let weatherVM = WeatherViewModel()
    let catalogVM = CatalogViewModel()
    let chatVM: ChatViewModel
    let feedVM = FeedViewModel()
    let templatesVM = PackTemplatesViewModel()
    let trailConditionsVM = TrailConditionsViewModel()
    let tripGoalsVM = TripGoalsViewModel()
    let gearVM = GearInventoryViewModel()
    let shoppingVM = ShoppingListViewModel()

    // Per-feature detail selections
    var selectedPackId: String?
    var selectedTripId: String?
    var selectedTemplateId: String?
    var selectedReportId: String?
    /// Gear to select when Gear Inventory opens on the Mac, from a catalog
    /// page's In Inventory. `GearInventoryView` consumes and clears it.
    var selectedGearId: String?
    /// A feed post to open over whatever is on screen, from a notification
    /// tap or a shared link. `PostLinkPresenter` resolves and clears it.
    var pendingPostLink: PostLink?
    /// A pack to open over whatever is on screen, from a shared pack link to a
    /// pack that is not the user's own. `PackLinkPresenter` resolves and clears it.
    var pendingPackLink: String?
    /// A shared-pack invite token to join, from an invite link or email.
    /// `PackLinkPresenter` joins, opens the pack and clears it.
    var pendingJoinToken: String?
    /// A trail report to open over its trip, from a trail-report notification
    /// tap. The trip's conditions section opens and clears it once loaded.
    var pendingTrailReport: (tripId: String, reportId: String)?

    /// The confirmation banner Gear Inventory shows, settable from outside it
    /// so a drop onto a pack in the Mac sidebar can report back with Undo.
    var gearBanner: ActionBanner?
    /// The Shopping List's confirmation banner (purchase and delete, with Undo).
    var shoppingBanner: ActionBanner?
    /// The Gear Catalog's confirmation banner ("Added to <pack>").
    var catalogBanner: ActionBanner?
    /// A pack the catalog list pushed from its banner's View Pack.
    var catalogShownPackId: String?

    // Active nav item
    var navItem: NavItem = .home

    // App-wide presentation
    var isGlobalSearchPresented = false
    /// Set to route straight into pack creation from outside the Packs screen,
    /// so a "Start Pack" call to action starts a pack instead of only landing on
    /// the list. `PacksListView` consumes and clears it.
    var isPackCreationRequested = false
    /// A pack just duplicated from someone else's pack detail. `PacksListView`
    /// switches to My Packs, opens it, and clears it.
    var duplicatedPackId: String?

    init() {
        // Back the assistant's pack tools with the local store, so it can find
        // packs by name and add items to them against the same data the Packs tab
        // shows. Without this every pack reads as missing, even ones on screen.
        chatVM = ChatViewModel(packTools: LocalChatPackTools(packsViewModel: packsVM))

        if VisualSampleData.isEnabled {
            VisualSampleData.apply(to: self)
        }
    }
}

enum PostLink: Equatable {
    case id(Int)
    case publicId(String)
}
