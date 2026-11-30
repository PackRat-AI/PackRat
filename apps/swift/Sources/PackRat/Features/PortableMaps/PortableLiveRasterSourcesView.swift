#if os(iOS)
import MapLibre
import SwiftUI

struct PortableLiveRasterSourcesView: View {
    @AppStorage("portableLiveRasterSources") private var storage = Data()
    @State private var name = ""
    @State private var template = ""
    @State private var scheme: PortableLiveRasterSource.Scheme = .xyz
    @State private var attribution = ""
    @State private var minZoom = 0
    @State private var maxZoom = 18
    @State private var center = ""

    private var sources: [PortableLiveRasterSource] {
        (try? JSONDecoder().decode([PortableLiveRasterSource].self, from: storage)) ?? []
    }

    var body: some View {
        Form {
            Section {
                ForEach(sources) { source in
                    NavigationLink {
                        PortableLiveRasterMap(source: source)
                    } label: {
                        Label(source.name, systemImage: "map")
                    }
                }
                .onDelete { offsets in
                    var remaining = sources
                    remaining.remove(atOffsets: offsets)
                    save(remaining)
                }
            }

            Section {
                TextField("Map name", text: $name)
                TextField("Tile URL template", text: $template, prompt: Text("https://maps.example/{z}/{x}/{y}.png"))
                    .keyboardType(.URL)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                Picker("Tile scheme", selection: $scheme) {
                    Text("XYZ").tag(PortableLiveRasterSource.Scheme.xyz)
                    Text("TMS").tag(PortableLiveRasterSource.Scheme.tms)
                }
                Stepper("Minimum zoom: \(minZoom)", value: $minZoom, in: 0...maxZoom)
                Stepper("Maximum zoom: \(maxZoom)", value: $maxZoom, in: minZoom...22)
                TextField("Attribution (optional)", text: $attribution)
                TextField("Start latitude, longitude (optional)", text: $center)
                    .autocorrectionDisabled()
                Button("Add Tile Source", systemImage: "plus") {
                    guard let source = draft else { return }
                    save(sources + [source])
                    name = ""
                    template = ""
                    attribution = ""
                    center = ""
                }
                .disabled(draft == nil)
            } header: {
                Text("Add Raster Tiles")
            } footer: {
                Text("Enter a trusted HTTPS tile URL with {z}, {x}, and {y}. Live maps need a connection to the tile server.")
            }
        }
        .navigationTitle("Live Tile Sources")
    }

    private var draft: PortableLiveRasterSource? {
        PortableLiveRasterSource(name: name, template: template, scheme: scheme, attribution: attribution,
                                 zoomRange: minZoom...maxZoom, centerText: center)
    }

    private func save(_ sources: [PortableLiveRasterSource]) {
        if let data = try? JSONEncoder().encode(sources) { storage = data }
    }
}

private struct PortableLiveRasterMap: View {
    let source: PortableLiveRasterSource
    @State private var error: String?

    var body: some View {
        Group {
            if let style = try? source.styleJSON() {
                PortableLiveRasterRenderer(style: style, source: source) { detail in
                    error = detail
                }
                .overlay(alignment: .top) {
                    if let error {
                        Label(error, systemImage: "exclamationmark.circle")
                            .font(.caption)
                            .padding(8)
                            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))
                    }
                }
            } else {
                ContentUnavailableView("Invalid Tile Source", systemImage: "map")
            }
        }
        .navigationTitle(source.name)
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct PortableLiveRasterRenderer: UIViewRepresentable {
    let style: String
    let source: PortableLiveRasterSource
    let onError: (String) -> Void

    func makeUIView(context: Context) -> MLNMapView {
        let map = MLNMapView(frame: .zero, styleJSON: style)
        map.delegate = context.coordinator
        let center = source.center
        let zoom = center == nil ? 1 : max(source.minZoom, min(source.maxZoom, 12))
        map.setCenter(CLLocationCoordinate2D(latitude: center?.latitude ?? 0, longitude: center?.longitude ?? 0),
                      zoomLevel: Double(zoom), animated: false)
        return map
    }

    func updateUIView(_ uiView: MLNMapView, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onError: onError) }

    final class Coordinator: NSObject, MLNMapViewDelegate {
        let onError: (String) -> Void

        init(onError: @escaping (String) -> Void) { self.onError = onError }

        func mapViewDidFailLoadingMap(_ mapView: MLNMapView, withError error: Error) {
            onError(error.localizedDescription)
        }
    }
}
#endif
