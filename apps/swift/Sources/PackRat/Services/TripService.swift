import Foundation

final class TripService: Sendable {
    static let shared = TripService()
    private let api: APIClient

    init(api: APIClient = .shared) { self.api = api }

    func listTrips(page: Int = 1, limit: Int = 30) async throws -> [Trip] {
        let endpoint = Endpoint(.get, "/api/trips", query: ["page": "\(page)", "limit": "\(limit)"])
        return try await api.send(endpoint)
    }

    /// `id` is caller-supplied so an offline-created trip keeps the same identity
    /// when the outbox replays its create against the server.
    func createTrip(
        id: String = UUID().uuidString.lowercased(),
        name: String,
        description: String? = nil,
        startDate: Date? = nil,
        endDate: Date? = nil,
        location: TripLocationBody? = nil,
        notes: String? = nil,
        packId: String? = nil,
        checklist: [TripChecklistItem]? = nil,
        log: TripLog? = nil,
        excludedFromStats: Bool = false,
        trailId: String? = nil,
        trailName: String? = nil,
        activity: String? = nil
    ) async throws -> Trip {
        let now = Date.iso8601Now()
        let body = CreateTripRequest(
            id: id,
            name: name,
            description: description,
            location: location,
            startDate: startDate.map { $0.iso8601String() },
            endDate: endDate.map { $0.iso8601String() },
            notes: notes,
            packId: packId,
            checklist: checklist,
            log: log,
            excludedFromStats: excludedFromStats,
            trailId: trailId,
            trailName: trailName,
            activity: activity,
            localCreatedAt: now,
            localUpdatedAt: now
        )
        let endpoint = Endpoint(.post, "/api/trips", body: body)
        return try await api.send(endpoint)
    }

    func updateTrip(
        _ tripId: String,
        name: String? = nil,
        description: String? = nil,
        startDate: Date? = nil,
        endDate: Date? = nil,
        location: TripLocationBody? = nil,
        notes: String? = nil,
        packId: String? = nil,
        checklist: [TripChecklistItem]? = nil,
        status: TripStatus? = nil,
        startedAt: String? = nil,
        completedAt: String? = nil,
        plannedRoute: [TripRoutePoint]? = nil,
        log: TripLog? = nil,
        excludedFromStats: Bool = false,
        weatherAlerts: Bool = true,
        trailId: String? = nil,
        trailName: String? = nil,
        /// `.none` leaves the server's activity as is; `.some(nil)` clears it.
        activity: String?? = .none
    ) async throws -> Trip {
        let body = UpdateTripRequest(
            name: name,
            description: description,
            location: location,
            startDate: startDate.map { $0.iso8601String() },
            endDate: endDate.map { $0.iso8601String() },
            notes: notes,
            packId: packId,
            checklist: checklist,
            status: status,
            startedAt: startedAt,
            completedAt: completedAt,
            plannedRoute: plannedRoute,
            trailId: trailId,
            trailName: trailName,
            activity: activity,
            log: log,
            excludedFromStats: excludedFromStats,
            weatherAlerts: weatherAlerts,
            localUpdatedAt: Date.iso8601Now()
        )
        let endpoint = Endpoint(.put, "/api/trips/\(tripId)", body: body)
        return try await api.send(endpoint)
    }

    func deleteTrip(_ tripId: String) async throws {
        let endpoint = Endpoint(.delete, "/api/trips/\(tripId)")
        try await api.sendDiscarding(endpoint)
    }
}
