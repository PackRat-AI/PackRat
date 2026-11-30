#if os(iOS)
import Foundation

enum PortableMapOverlay: String, CaseIterable, Identifiable, Sendable {
    case mvum
    case land
    case camping

    var id: String { rawValue }

    var label: String {
        switch self {
        case .mvum: return String(localized: "Motor vehicle use reference")
        case .land: return String(localized: "BLM surface management")
        case .camping: return String(localized: "BLM camping")
        }
    }

    var guidance: String {
        switch self {
        case .mvum: return String(localized: "Check the official motor vehicle use map and active closure orders before travel.")
        case .land: return String(localized: "Land management boundaries do not establish public access.")
        case .camping: return String(localized: "Check official access, open status, fees and restrictions before travel.")
        }
    }

    private var referenceTypes: Set<String> {
        switch self {
        case .mvum: return ["usfs-mvum-roads", "usfs-mvum-trails"]
        case .land: return ["blm-surface-management"]
        case .camping: return ["blm-campground", "blm-developed-campsite", "blm-primitive-campsite"]
        }
    }

    private var geometryTypes: Set<String> {
        switch self {
        case .mvum: return ["LineString", "MultiLineString"]
        case .land: return ["Polygon", "MultiPolygon"]
        case .camping: return ["Point"]
        }
    }

    private var styleLayer: [String: Any] {
        let definition: (type: String, paint: [String: Any])
        switch self {
        case .mvum:
            definition = ("line", ["line-color": "#87552c", "line-width": 2.3, "line-dasharray": [3, 2]])
        case .land:
            definition = ("fill", ["fill-color": "#e8ab49", "fill-opacity": 0.24, "fill-outline-color": "#946819"])
        case .camping:
            definition = ("circle", ["circle-color": "#126759", "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.5, "circle-radius": 5])
        }
        return ["id": "reference-\(rawValue)", "source": "reference-\(rawValue)", "type": definition.type, "paint": definition.paint]
    }

    struct Provenance: Sendable {
        let sources: [URL]
        let retrievedAt: String
    }

    static func installed(for map: InstalledPortableMap) -> [Self] {
        allCases.filter { kind in
            guard let path = try? kind.url(for: map) else { return false }
            return FileManager.default.fileExists(atPath: path.path)
        }
    }

    static func install(from source: URL, for map: InstalledPortableMap) throws -> Self {
        let input = try readMapDocument(source)
        let document = try parse(input)
        guard let kind = allCases.first(where: { $0.matches(document.features) }) else {
            throw PortableMapError.invalidOverlay
        }
        // Replacing a layer uses atomic data writes within the installed archive directory.
        try input.write(to: kind.url(for: map), options: .atomic)
        return kind
    }

    func provenance(for map: InstalledPortableMap) throws -> Provenance {
        try Self.parse(readMapDocument(url(for: map))).provenance
    }

    static func styleJSON(for map: InstalledPortableMap, showing overlays: Set<Self>, route: [[Double]]) throws -> String {
        let base = try PortableMapArchive.styleJSON(for: map)
        let hasRoute = route.count >= 2 && route.allSatisfy { coordinate in
            coordinate.count == 2 && (-180...180).contains(coordinate[0]) && (-90...90).contains(coordinate[1])
        }
        guard !overlays.isEmpty || hasRoute else { return base }
        guard var style = try JSONSerialization.jsonObject(with: Data(base.utf8)) as? [String: Any],
              var sources = style["sources"] as? [String: Any],
              var layers = style["layers"] as? [[String: Any]] else { throw CocoaError(.fileReadCorruptFile) }
        // Fill below linear and point reference layers.
        for kind in [Self.land, .mvum, .camping] where overlays.contains(kind) {
            let document = try parse(readMapDocument(kind.url(for: map)))
            sources["reference-\(kind.rawValue)"] = [
                "type": "geojson",
                "data": ["type": "FeatureCollection", "features": document.features],
            ]
            layers.append(kind.styleLayer)
        }
        if hasRoute {
            sources["saved-trip"] = [
                "type": "geojson",
                "data": [
                    "type": "Feature",
                    "properties": [:] as [String: String],
                    "geometry": ["type": "LineString", "coordinates": route],
                ],
            ]
            layers.append([
                "id": "saved-trip-outline", "source": "saved-trip", "type": "line",
                "layout": ["line-cap": "round", "line-join": "round"],
                "paint": ["line-color": "#ffffff", "line-width": 7],
            ])
            layers.append([
                "id": "saved-trip-line", "source": "saved-trip", "type": "line",
                "layout": ["line-cap": "round", "line-join": "round"],
                "paint": ["line-color": "#275DAB", "line-width": 4],
            ])
        }
        style["sources"] = sources
        style["layers"] = layers
        return String(decoding: try JSONSerialization.data(withJSONObject: style), as: UTF8.self)
    }

    private func url(for map: InstalledPortableMap) throws -> URL {
        try PortableMapArchive.url(for: map).deletingLastPathComponent().appendingPathComponent("reference-\(rawValue).geojson")
    }

    private func matches(_ features: [[String: Any]]) -> Bool {
        features.allSatisfy { feature in
            guard feature["type"] as? String == "Feature",
                  let properties = feature["properties"] as? [String: Any],
                  let referenceType = properties["referenceType"] as? String,
                  let geometry = feature["geometry"] as? [String: Any],
                  let geometryType = geometry["type"] as? String,
                  geometry["coordinates"] is [Any] else { return false }
            return referenceTypes.contains(referenceType) && geometryTypes.contains(geometryType)
        }
    }

    private static func parse(_ input: Data) throws -> (features: [[String: Any]], provenance: Provenance) {
        guard let object = try JSONSerialization.jsonObject(with: input) as? [String: Any],
              object["type"] as? String == "FeatureCollection",
              let metadata = object["metadata"] as? [String: Any],
              let sources = metadata["sources"] as? [String], !sources.isEmpty,
              let retrievedAt = metadata["retrievedAt"] as? String, !retrievedAt.isEmpty,
              let features = object["features"] as? [[String: Any]], !features.isEmpty else {
            throw PortableMapError.invalidOverlay
        }
        let sourceURLs = sources.compactMap(URL.init(string:))
        guard sourceURLs.count == sources.count,
              sourceURLs.allSatisfy({ $0.scheme?.lowercased() == "https" && $0.host != nil }) else {
            throw PortableMapError.invalidOverlay
        }
        return (features, .init(sources: sourceURLs, retrievedAt: retrievedAt))
    }
}
#endif
