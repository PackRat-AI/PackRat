#if os(iOS)
import Defaults
import MapLibre
import SwiftUI
import UniformTypeIdentifiers

struct PortableMapsView: View {
    var plannedRoute: [TripRoutePoint] = []
    @State private var library = PortableMapLibrary.shared
    @Default(.offlineMapsAllowCellular) private var allowCellular
    @State private var choosingFile = false
    @State private var selectingArchive = false
    @State private var confirmingDelete: InstalledPortableMap?
    @State private var confirmingDownloadAll = false

    private var missingRegions: [PortableMapCatalog.Region] {
        var digests = Set(library.maps.map(\.id))
        return library.catalogRegions.filter { digests.insert($0.archive.sha256).inserted }
    }

    private var remainingDownloadSize: Int64? {
        var total: Int64 = 0
        for region in missingRegions {
            let (bytes, overflow) = total.addingReportingOverflow(region.archive.bytes)
            guard !overflow else { return nil }
            total = bytes
        }
        return total
    }

    var body: some View {
        List {
            importSection
            statusSections
            catalogSection
            installedSection
            Section {
                NavigationLink {
                    PortableLiveRasterSourcesView()
                } label: {
                    Label("Live Tile Sources", systemImage: "network")
                }
            }
        }
        .navigationTitle("Portable Maps")
        .fileImporter(isPresented: $choosingFile, allowedContentTypes: selectingArchive ? [.item] : [.json]) { result in
            if selectingArchive { library.pickArchive(result) }
            else { library.pickDocument(result) }
        }
        .confirmationDialog("Delete this portable map?", isPresented: Binding(
            get: { confirmingDelete != nil },
            set: { if !$0 { confirmingDelete = nil } }
        ), titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                if let confirmingDelete { library.delete(confirmingDelete) }
                confirmingDelete = nil
            }
        }
    }

    private var importSection: some View {
        Section {
            Button("Open Map Catalog or Integrity Record", systemImage: "doc.badge.plus") {
                selectingArchive = false
                choosingFile = true
            }
            .disabled(library.isBusy)

            if library.selectedIntegrity != nil {
                Button("Choose PMTiles Archive", systemImage: "map") {
                    selectingArchive = true
                    choosingFile = true
                }
                .disabled(library.isBusy)
            }
        } footer: {
            Text("Use a catalog or verification record from a source you trust. Imports use a local copy so the map remains available after you eject external storage.")
        }
    }

    @ViewBuilder
    private var statusSections: some View {
        if let activity = library.activity {
            Section {
                HStack {
                    ProgressView()
                    Text(activity)
                }
                Button("Cancel", role: .cancel) { library.cancel() }
            }
        }

        if let error = library.error {
            Section {
                Label(error, systemImage: "exclamationmark.circle")
                    .foregroundStyle(.red)
            }
        }
    }

    @ViewBuilder
    private var catalogSection: some View {
        if !library.catalogRegions.isEmpty {
            Section("Catalog Regions") {
                if let size = remainingDownloadSize, missingRegions.count > 1 {
                    Button("Download All Remaining · \(size.fileSizeText)", systemImage: "square.and.arrow.down") {
                        confirmingDownloadAll = true
                    }
                    .disabled(library.isBusy)
                    .confirmationDialog("Download all available regions?", isPresented: $confirmingDownloadAll) {
                        Button("Download \(missingRegions.count) regions") {
                            library.download(missingRegions, allowsCellular: allowCellular)
                        }
                    } message: {
                        Text("This downloads \(size.fileSizeText). Maps already verified remain available if you cancel or a download fails.")
                    }
                }
                ForEach(library.catalogRegions) { region in
                    Button {
                        library.download([region], allowsCellular: allowCellular)
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(region.name)
                            Text(region.archive.bytes.fileSizeText)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .disabled(library.isBusy || library.maps.contains { $0.id == region.archive.sha256 })
                }
            }
        }
    }

    private var installedSection: some View {
        Section("Installed Maps") {
            if library.maps.isEmpty {
                Text("No portable maps installed")
                    .foregroundStyle(.secondary)
            }
            ForEach(library.maps) { map in
                NavigationLink {
                    PortableInstalledMapView(map: map, plannedRoute: plannedRoute)
                } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(map.name)
                        Text(map.integrity.bytes.fileSizeText)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .swipeActions {
                    Button("Delete", role: .destructive) { confirmingDelete = map }
                        .disabled(library.isBusy)
                }
            }
        }
    }

}

@MainActor
@Observable
private final class PortableMapLibrary {
    static let shared = PortableMapLibrary()

    private(set) var maps: [InstalledPortableMap] = []
    private(set) var catalogRegions: [PortableMapCatalog.Region] = []
    private(set) var selectedIntegrity: PortableMapIntegrity?
    private var selectedAttribution: String?
    private(set) var activity: String?
    private(set) var error: String?
    private var work: Task<Void, Never>?
    var isBusy: Bool { work != nil }

    private init() {
        do {
            try PortableMapArchive.removeAbandonedStages()
            maps = try PortableMapArchive.installedMaps()
            if let catalog = try PortableMapArchive.savedCatalog() {
                catalogRegions = catalog.regions
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func pickDocument(_ result: Result<URL, any Error>) {
        guard !isBusy else { return }
        error = nil
        selectedIntegrity = nil
        selectedAttribution = nil
        do {
            let url = try result.get()
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            if let catalog = try? PortableMapCatalog.read(from: url) {
                try PortableMapArchive.saveCatalog(catalog)
                catalogRegions = catalog.regions
            } else {
                (selectedIntegrity, selectedAttribution) = try PortableMapArchive.readRecord(from: url)
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func pickArchive(_ result: Result<URL, any Error>) {
        guard let selectedIntegrity else { return }
        do {
            let source = try result.get()
            let title = source.deletingPathExtension().lastPathComponent
            let attribution = selectedAttribution
            start(activity: String(localized: "Verifying archive…"), operations: [{
                let scoped = source.startAccessingSecurityScopedResource()
                defer { if scoped { source.stopAccessingSecurityScopedResource() } }
                return try PortableMapArchive.install(from: source, name: title, integrity: selectedIntegrity, attribution: attribution)
            }])
        } catch {
            self.error = error.localizedDescription
        }
    }

    private typealias Installation = @Sendable () async throws -> InstalledPortableMap

    func download(_ regions: [PortableMapCatalog.Region], allowsCellular: Bool) {
        let operations: [Installation] = regions.map { region in { @Sendable in
            try PortableMapArchive.checkCapacity(bytes: region.archive.bytes, downloading: true)
            let configuration = URLSessionConfiguration.ephemeral
            configuration.allowsCellularAccess = allowsCellular
            let delegate = PortableMapDownloadDelegate(expectedBytes: region.archive.bytes)
            let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
            defer { session.finishTasksAndInvalidate() }
            let (file, response) = try await session.download(from: region.archive.url)
            defer { try? FileManager.default.removeItem(at: file) }
            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                  http.url?.scheme?.lowercased() == "https" else {
                throw PortableMapError.invalidResponse
            }
            return try PortableMapArchive.install(from: file, name: region.name, integrity: region.archive.integrity, attribution: region.archive.attribution)
        } }
        start(activity: String(localized: "Downloading and verifying map…"), operations: operations)
    }

    func cancel() { work?.cancel() }

    func delete(_ map: InstalledPortableMap) {
        guard !isBusy else { return }
        error = nil
        do {
            try PortableMapArchive.delete(map)
            maps = try PortableMapArchive.installedMaps()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func start(activity: String, operations: [Installation]) {
        guard !isBusy, !operations.isEmpty else { return }
        self.activity = activity
        error = nil
        work = Task {
            defer {
                self.activity = nil
                work = nil
            }
            do {
                for (index, operation) in operations.enumerated() {
                    try Task.checkCancellation()
                    if operations.count > 1 {
                        self.activity = String(localized: "\(index + 1) of \(operations.count) · \(activity)")
                    }
                    let worker = Task.detached(priority: .userInitiated, operation: operation)
                    let installed = try await withTaskCancellationHandler {
                        try await worker.value
                    } onCancel: {
                        worker.cancel()
                    }
                    maps.removeAll { $0.id == installed.id }
                    maps.append(installed)
                    maps.sort { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
                }
            } catch is CancellationError {
                // A cancelled import never activates its staging directory.
            } catch let urlError as URLError where urlError.code == .cancelled && Task.isCancelled {
                // URLSession surfaces explicit cancellation as URLError.
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

private final class PortableMapDownloadDelegate: NSObject, URLSessionDownloadDelegate, Sendable {
    let expectedBytes: Int64

    init(expectedBytes: Int64) {
        self.expectedBytes = expectedBytes
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        if totalBytesWritten > expectedBytes || totalBytesExpectedToWrite > expectedBytes {
            downloadTask.cancel()
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {}

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest
    ) async -> URLRequest? {
        request.url?.scheme?.lowercased() == "https" ? request : nil
    }
}

private struct PortableInstalledMapView: View {
    let map: InstalledPortableMap
    let plannedRoute: [TripRoutePoint]
    @State private var style: String?
    @State private var error: String?
    @State private var showingLayers = false
    @State private var choosingLayer = false
    @State private var visibleLayers: Set<PortableMapOverlay> = []
    @State private var layerProvenance: [PortableMapOverlay: PortableMapOverlay.Provenance] = [:]
    @State private var layerRevision = 0
    @State private var installingLayer = false
    @State private var showingLocation = false

    private struct StyleRevision: Equatable {
        let visibleLayers: Set<PortableMapOverlay>
        let layerRevision: Int
    }

    var body: some View {
        VStack(spacing: 0) {
            if let style {
                Renderer(map: map, style: style, showingLocation: showingLocation) { error = $0 }
            } else if error == nil {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            if let error {
                Text(error).font(.footnote).foregroundStyle(.red).padding()
            }
            if let attribution = map.attribution {
                Text(attribution).font(.footnote).padding(.horizontal).padding(.vertical, 6)
            }
        }
        .navigationTitle(map.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button(showingLocation ? "Hide My Location" : "Show My Location", systemImage: showingLocation ? "location.fill" : "location") {
                    showingLocation.toggle()
                }
                .disabled(style == nil)
                Button("Map Layers", systemImage: "square.3.layers.3d") { showingLayers = true }
            }
        }
        .sheet(isPresented: $showingLayers) { layerSheet }
        .task {
            let worker = Task.detached {
                let entries: [(PortableMapOverlay, PortableMapOverlay.Provenance)] = PortableMapOverlay.installed(for: map).compactMap { layer in
                    guard let provenance = try? layer.provenance(for: map) else { return nil }
                    return (layer, provenance)
                }
                return Dictionary(uniqueKeysWithValues: entries)
            }
            let saved = await worker.value
            guard !Task.isCancelled else { return }
            layerProvenance.merge(saved) { current, _ in current }
            visibleLayers.formUnion(saved.keys)
        }
        .task(id: StyleRevision(visibleLayers: visibleLayers, layerRevision: layerRevision)) {
            let activeLayers = visibleLayers
            let route = plannedRoute.map { [$0.longitude, $0.latitude] }
            do {
                let update = try await Task.detached {
                    try PortableMapOverlay.styleJSON(for: map, showing: activeLayers, route: route)
                }.value
                try Task.checkCancellation()
                self.error = nil
                style = update
            } catch is CancellationError {
                // The newer layer selection owns the next style update.
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private var layerSheet: some View {
        NavigationStack {
            List {
                Section {
                    Button("Import Reference Layer", systemImage: "doc.badge.plus") { choosingLayer = true }
                        .disabled(installingLayer)
                    if installingLayer { ProgressView() }
                    if let error { Text(error).foregroundStyle(.red) }
                } footer: {
                    Text("Choose a layer with source and snapshot details. Confirm access and restrictions with the relevant agency.")
                }
                ForEach(PortableMapOverlay.allCases) { layer in
                    if let provenance = layerProvenance[layer] {
                        referenceLayer(layer, provenance: provenance)
                    }
                }
            }
            .navigationTitle("Reference Layers")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { showingLayers = false }
                }
            }
            .fileImporter(isPresented: $choosingLayer, allowedContentTypes: [.json, .item]) { result in
                importLayer(result)
            }
        }
    }

    private func referenceLayer(_ layer: PortableMapOverlay, provenance: PortableMapOverlay.Provenance) -> some View {
        Section {
            Toggle(layer.label, isOn: Binding(
                get: { visibleLayers.contains(layer) },
                set: { enabled in
                    if enabled { visibleLayers.insert(layer) }
                    else { visibleLayers.remove(layer) }
                }
            ))
            Text(provenance.retrievedAt)
            ForEach(provenance.sources, id: \.self) { source in
                Link(source.host ?? source.absoluteString, destination: source)
            }
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                if layer == .camping {
                    campingLegend("Campground", color: Color(red: 18 / 255, green: 103 / 255, blue: 89 / 255))
                    campingLegend("Developed campsite", color: Color(red: 40 / 255, green: 84 / 255, blue: 160 / 255))
                    campingLegend("Primitive campsite", color: Color(red: 141 / 255, green: 73 / 255, blue: 36 / 255))
                }
                Text(layer.guidance)
            }
        }
    }

    private func campingLegend(_ label: LocalizedStringKey, color: Color) -> some View {
        Label {
            Text(label)
        } icon: {
            Image(systemName: "circle.fill")
                .foregroundStyle(color)
        }
    }

    private func importLayer(_ result: Result<URL, any Error>) {
        guard !installingLayer else { return }
        installingLayer = true
        error = nil
        Task {
            defer { installingLayer = false }
            do {
                let url = try result.get()
                let (kind, provenance) = try await Task.detached {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    let kind = try PortableMapOverlay.install(from: url, for: map)
                    return (kind, try kind.provenance(for: map))
                }.value
                layerProvenance[kind] = provenance
                visibleLayers.insert(kind)
                layerRevision += 1
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    private struct Renderer: UIViewRepresentable {
        let map: InstalledPortableMap
        let style: String
        let showingLocation: Bool
        let onError: (String) -> Void

        func makeUIView(context: Context) -> MLNMapView {
            let view = MLNMapView(frame: .zero, styleJSON: style)
            view.delegate = context.coordinator
            view.setCenter(CLLocationCoordinate2D(latitude: map.latitude, longitude: map.longitude), zoomLevel: map.zoom, animated: false)
            return view
        }

        func updateUIView(_ uiView: MLNMapView, context: Context) {
            if context.coordinator.style != style {
                context.coordinator.style = style
                uiView.styleJSON = style
            }
            if uiView.showsUserLocation != showingLocation {
                uiView.showsUserLocation = showingLocation
                uiView.userTrackingMode = showingLocation ? .follow : .none
            }
        }

        func makeCoordinator() -> Coordinator { Coordinator(style: style, onError: onError) }
    }

    private final class Coordinator: NSObject, MLNMapViewDelegate {
        var style: String
        let onError: (String) -> Void

        init(style: String, onError: @escaping (String) -> Void) {
            self.style = style
            self.onError = onError
        }

        func mapViewDidFailLoadingMap(_ mapView: MLNMapView, withError error: Error) {
            onError(error.localizedDescription)
        }
    }
}
#endif
