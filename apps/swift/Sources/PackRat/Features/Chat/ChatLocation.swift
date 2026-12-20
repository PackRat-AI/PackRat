import CoreLocation
import MapKit
import Foundation

/// The place the assistant should treat as "where I am" for this conversation.
///
/// Sent on every cloud request as `location` (the API appends it to the system
/// prompt — see `packages/api/src/routes/chat.ts`) and added to the on-device
/// instructions, so "what's the weather like?" and "which trails are near me?"
/// resolve without the user naming a place. Mirrors Android's chat location pill
/// (`apps/expo/features/ai/components/LocationContext.tsx`).
struct ChatLocation: Equatable, Sendable {
    enum Source: Equatable, Sendable {
        /// Read from the device's GPS.
        case current
        /// A place the user picked or saved in Weather.
        case saved
    }

    let name: String
    let latitude: Double?
    let longitude: Double?
    let source: Source

    init(name: String, latitude: Double?, longitude: Double?, source: Source) {
        self.name = name
        self.latitude = latitude
        self.longitude = longitude
        self.source = source
    }

    init(_ weather: WeatherLocation) {
        self.init(name: weather.displayName, latitude: weather.lat, longitude: weather.lon, source: .saved)
    }

    /// The text the model reads. Coordinates ride along so the weather and trail
    /// tools can tell one Springfield from another.
    var promptDescription: String {
        guard let latitude, let longitude else { return name }
        return "\(name) (\(String(format: "%.4f", latitude)), \(String(format: "%.4f", longitude)))"
    }
}

enum ChatLocationError: LocalizedError {
    case denied
    case unavailable

    var errorDescription: String? {
        switch self {
        case .denied:
            return "Location access is off for PackRat. You can turn it on in Settings, or pick a place instead."
        case .unavailable:
            return "Your location couldn't be found right now. Try again, or pick a place instead."
        }
    }
}

/// One-shot "where am I?" for the chat, named by reverse geocoding.
@MainActor
final class ChatCurrentLocationProvider: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var authorizationContinuation: CheckedContinuation<CLAuthorizationStatus, Never>?
    private var locationContinuation: CheckedContinuation<CLLocation, Error>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    func currentLocation() async throws -> ChatLocation {
        let status = await authorize()
        guard status != .denied, status != .restricted else { throw ChatLocationError.denied }

        let location = try await requestLocation()
        let name = await placeName(for: location)
        return ChatLocation(
            name: name,
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            source: .current
        )
    }

    private func authorize() async -> CLAuthorizationStatus {
        let status = manager.authorizationStatus
        guard status == .notDetermined else { return status }
        return await withCheckedContinuation { continuation in
            authorizationContinuation = continuation
            manager.requestWhenInUseAuthorization()
        }
    }

    private func requestLocation() async throws -> CLLocation {
        if let recent = manager.location, abs(recent.timestamp.timeIntervalSinceNow) < 300 {
            return recent
        }
        return try await withCheckedThrowingContinuation { continuation in
            locationContinuation = continuation
            manager.requestLocation()
        }
    }

    private func placeName(for location: CLLocation) async -> String {
        if let name = await geocodedName(for: location) { return name }
        return String(format: "%.3f, %.3f", location.coordinate.latitude, location.coordinate.longitude)
    }

    private func geocodedName(for location: CLLocation) async -> String? {
        if #available(iOS 26.0, macOS 26.0, *) {
            guard let request = MKReverseGeocodingRequest(location: location),
                  let item = try? await request.mapItems.first
            else { return nil }
            return item.addressRepresentations?.cityWithContext ?? item.name
        }
        return await legacyGeocodedName(for: location)
    }

    private func legacyGeocodedName(for location: CLLocation) async -> String? {
        guard let placemark = try? await CLGeocoder().reverseGeocodeLocation(location).first else { return nil }
        let place: String? = placemark.locality ?? placemark.name
        let area: String? = placemark.administrativeArea ?? placemark.country
        let parts: [String] = [place, area].compactMap { $0 }.filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        guard status != .notDetermined else { return }
        Task { @MainActor in
            authorizationContinuation?.resume(returning: status)
            authorizationContinuation = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in
            locationContinuation?.resume(returning: location)
            locationContinuation = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let denied = (error as? CLError)?.code == .denied
        Task { @MainActor in
            locationContinuation?.resume(throwing: denied ? ChatLocationError.denied : ChatLocationError.unavailable)
            locationContinuation = nil
        }
    }
}
