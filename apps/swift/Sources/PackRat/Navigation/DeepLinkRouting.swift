import Foundation

@MainActor
extension AppState {
    @discardableResult
    func apply(_ deepLink: DeepLink) -> Bool {
        switch deepLink {
        case .home:
            navItem = .home
            return true
        case .pack(let id):
            // A shared link to someone else's pack has no row in the Packs
            // list to select, so it opens over whatever is on screen.
            guard packsVM.packs.contains(where: { $0.id == id }) else {
                pendingPackLink = id
                return true
            }
            navItem = .packs
            selectedPackId = id
            return true
        case .trip(let id):
            guard NavItem.trips.isFeatureEnabled else { return false }
            navItem = .trips
            selectedTripId = id
            return true
        case .feed:
            guard NavItem.feed.isFeatureEnabled else { return false }
            navItem = .feed
            return true
        case .weather:
            navItem = .weather
            return true
        case .weatherAlert(let weatherLocationId):
            navItem = .weather
            weatherVM.pendingAlertDeepLinkLocationId = weatherLocationId
            return true
        case .post(let id):
            guard NavItem.feed.isFeatureEnabled else { return false }
            pendingPostLink = .id(id)
            return true
        case .sharedPost(let publicId):
            guard NavItem.feed.isFeatureEnabled else { return false }
            pendingPostLink = .publicId(publicId)
            return true
        case .joinSharedPack(let token):
            guard NavItem.sharedPacks.isFeatureEnabled || KeychainService.shared.sessionToken == nil else { return false }
            pendingJoinToken = token
            return true
        case .sharedPacks:
            guard NavItem.sharedPacks.isFeatureEnabled else { return false }
            navItem = .sharedPacks
            return true
        case .unknown:
            return false
        }
    }
}
