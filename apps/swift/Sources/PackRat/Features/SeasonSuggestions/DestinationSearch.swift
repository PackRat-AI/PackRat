import CoreLocation
import MapKit
import SwiftUI

// MARK: - Place completions

/// A place offered while the user types a destination: its name and the
/// region it sits in.
struct DestinationSuggestion: Identifiable, Hashable {
    let title: String
    let subtitle: String

    var id: String { "\(title)|\(subtitle)" }

    /// "Yosemite National Park, CA, United States": what the season lookup
    /// receives, so a common name resolves to the right place.
    var destination: String {
        [title, subtitle].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

/// Live place matches for the destination search, as the user types.
@Observable
@MainActor
final class DestinationCompleter: NSObject, MKLocalSearchCompleterDelegate {
    private(set) var results: [DestinationSuggestion] = []
    private(set) var isSearching = false

    private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = [.address, .pointOfInterest]
    }

    func update(_ query: String) {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else {
            completer.cancel()
            results = []
            isSearching = false
            return
        }
        isSearching = true
        completer.queryFragment = trimmed
    }

    nonisolated func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        let found = completer.results.map {
            DestinationSuggestion(title: $0.title, subtitle: $0.subtitle)
        }
        Task { @MainActor in
            self.results = found
            self.isSearching = false
        }
    }

    nonisolated func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        // No matches is a normal outcome while typing; the typed text can
        // still be submitted as the destination.
        Task { @MainActor in
            self.results = []
            self.isSearching = false
        }
    }
}

// MARK: - Current location

/// Turns the user's current position into a place name the season lookup
/// understands, asking for location permission the first time.
@MainActor
final class CurrentPlaceLocator: NSObject, CLLocationManagerDelegate {
    enum Failure: Error {
        case denied
        case unavailable
    }

    private let manager = CLLocationManager()
    private var continuation: CheckedContinuation<CLLocation, Error>?
    private var timeout: Task<Void, Never>?
    /// Long enough for a cold Wi-Fi or GPS fix, short enough that a prompt the
    /// system never shows doesn't leave the row spinning.
    private static let fixTimeout: Duration = .seconds(20)

    override init() {
        super.init()
        manager.delegate = self
        // A town-level fix is all a season lookup needs, and it arrives fast.
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
    }

    func currentPlaceName() async throws -> String {
        let location = try await fix()
        let placemark = try? await CLGeocoder().reverseGeocodeLocation(location).first
        guard let placemark, let name = Self.name(of: placemark) else { throw Failure.unavailable }
        return name
    }

    private func fix() async throws -> CLLocation {
        // A second tap while the first is still locating replaces it.
        continuation?.resume(throwing: CancellationError())
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            timeout?.cancel()
            timeout = Task { [weak self] in
                try? await Task.sleep(for: Self.fixTimeout)
                guard !Task.isCancelled else { return }
                self?.finish(.failure(Failure.unavailable))
            }
            requestForCurrentAuthorization()
        }
    }

    private func requestForCurrentAuthorization() {
        switch manager.authorizationStatus {
        case .notDetermined:
            manager.requestWhenInUseAuthorization()
        case .denied, .restricted:
            finish(.failure(Failure.denied))
        default:
            #if os(macOS)
            // One-shot requestLocation often never calls back on the Mac;
            // streaming and stopping at the first fix is reliable there.
            manager.startUpdatingLocation()
            #else
            manager.requestLocation()
            #endif
        }
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        timeout?.cancel()
        timeout = nil
        #if os(macOS)
        manager.stopUpdatingLocation()
        #endif
        guard let continuation else { return }
        self.continuation = nil
        continuation.resume(with: result)
    }

    /// "Moab, UT": the town and its state or province, falling back to the
    /// nearest named feature when the user is out of town.
    private static func name(of placemark: CLPlacemark) -> String? {
        let place = placemark.locality ?? placemark.areasOfInterest?.first ?? placemark.name
        let parts = [place, placemark.administrativeArea ?? placemark.country]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    // MARK: CLLocationManagerDelegate

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in
            guard self.continuation != nil, manager.authorizationStatus != .notDetermined else { return }
            self.requestForCurrentAuthorization()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in self.finish(.success(location)) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let denied = (error as? CLError)?.code == .denied
        Task { @MainActor in self.finish(.failure(denied ? Failure.denied : Failure.unavailable)) }
    }
}
