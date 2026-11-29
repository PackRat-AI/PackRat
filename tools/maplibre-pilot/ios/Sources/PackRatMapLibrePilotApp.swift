import MapLibre
import SwiftUI

@main
struct PackRatMapLibrePilotApp: App {
    private let styles = Result {
        try LocalStyles(
            bundle: .main,
            useVector: ProcessInfo.processInfo.arguments.contains("--vector")
        )
    }

    init() {
        let session = URLSessionConfiguration.ephemeral
        session.protocolClasses = [RejectRemoteRequests.self]
        MLNNetworkConfiguration.sharedManager.sessionConfiguration = session
    }

    var body: some Scene {
        WindowGroup {
            switch styles {
            case let .success(styles):
                PilotView(styles: styles)
            case let .failure(error):
                ContentUnavailableView(
                    "Map assets unavailable",
                    systemImage: "map",
                    description: Text(error.localizedDescription)
                )
            }
        }
    }
}

private struct LocalStyles {
    let day: String
    let night: String?
    let caption: String
    let usesVector: Bool

    init(bundle: Bundle, useVector: Bool) throws {
        let archive: URL
        if useVector {
            let documents = try FileManager.default.url(
                for: .documentDirectory,
                in: .userDomainMask,
                appropriateFor: nil,
                create: false
            )
            archive = documents.appendingPathComponent("boulder.pmtiles")
            guard FileManager.default.fileExists(atPath: archive.path) else {
                throw CocoaError(.fileNoSuchFile, userInfo: [NSFilePathErrorKey: archive.path])
            }
        } else {
            guard let bundledArchive = bundle.url(forResource: "synthetic", withExtension: "pmtiles") else {
                throw CocoaError(.fileNoSuchFile)
            }
            archive = bundledArchive
        }
        let archiveURI = "pmtiles://" + archive.absoluteString

        func loadStyle(_ name: String) throws -> String {
            guard let style = bundle.url(forResource: name, withExtension: "json") else {
                throw CocoaError(.fileNoSuchFile)
            }
            return try String(contentsOf: style, encoding: .utf8)
                .replacingOccurrences(of: "ARCHIVE_URL_PLACEHOLDER", with: archiveURI)
        }

        usesVector = useVector
        day = try loadStyle(useVector ? "vector" : "day")
        night = useVector ? nil : try loadStyle("night")
        caption = useVector
            ? "Boulder vector extract · HTTP requests blocked"
            : "Synthetic Boulder fixture · HTTP requests blocked"
    }
}

private struct PilotView: View {
    let styles: LocalStyles
    @State private var night = ProcessInfo.processInfo.arguments.contains("--night")
    @State private var loadError: String?

    var body: some View {
        VStack(spacing: 0) {
            if styles.night != nil {
                Picker("Map appearance", selection: $night) {
                    Text("Day").tag(false)
                    Text("Night").tag(true)
                }
                .pickerStyle(.segmented)
                .padding()
            }

            LocalMap(
                style: (night ? styles.night : nil) ?? styles.day,
                usesVector: styles.usesVector
            ) { error in
                loadError = error
            }

            if let loadError {
                Text(loadError)
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .padding()
            }

            VStack(spacing: 4) {
                Text(styles.caption)
                if styles.usesVector {
                    Text("© OpenStreetMap contributors · ESA WorldCover (CC BY 4.0)")
                }
            }
            .font(.footnote)
            .padding()
        }
    }
}

private struct LocalMap: UIViewRepresentable {
    let style: String
    let usesVector: Bool
    let onLoadError: (String?) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(style: style, onLoadError: onLoadError)
    }

    func makeUIView(context: Context) -> MLNMapView {
        let map = MLNMapView(frame: .zero, styleJSON: style)
        map.delegate = context.coordinator
        map.setCenter(
            usesVector
                ? CLLocationCoordinate2D(latitude: 39.997, longitude: -105.306)
                : CLLocationCoordinate2D(latitude: 40.02, longitude: -105.35),
            zoomLevel: usesVector ? 12.1 : 11.2,
            animated: false
        )
        return map
    }

    func updateUIView(_ map: MLNMapView, context: Context) {
        guard context.coordinator.style != style else { return }
        context.coordinator.style = style
        map.styleJSON = style
    }

    final class Coordinator: NSObject, MLNMapViewDelegate {
        var style: String
        let onLoadError: (String?) -> Void

        init(style: String, onLoadError: @escaping (String?) -> Void) {
            self.style = style
            self.onLoadError = onLoadError
        }

        func mapViewDidFinishLoadingMap(_ mapView: MLNMapView) {
            onLoadError(nil)
        }

        func mapViewDidFailLoadingMap(_ mapView: MLNMapView, withError error: Error) {
            onLoadError(error.localizedDescription)
        }
    }
}

private final class RejectRemoteRequests: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool {
        guard let scheme = request.url?.scheme else { return false }
        return scheme == "http" || scheme == "https"
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
    }

    override func stopLoading() {}
}
