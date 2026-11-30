#if os(iOS)
import Foundation

struct PortableLiveRasterSource: Codable, Identifiable {
    enum Scheme: String, CaseIterable, Codable {
        case xyz
        case tms
    }

    let id: UUID
    let name: String
    let template: String
    let scheme: Scheme
    let attribution: String
    let minZoom: Int
    let maxZoom: Int
    let center: Center?

    struct Center: Codable {
        let latitude: Double
        let longitude: Double
    }

    init?(name: String, template: String, scheme: Scheme, attribution: String, zoomRange: ClosedRange<Int>, centerText: String = "") {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let template = template.trimmingCharacters(in: .whitespacesAndNewlines)
        let coordinate = centerText.trimmingCharacters(in: .whitespacesAndNewlines)
        let center = Self.parseCenter(coordinate)
        guard (coordinate.isEmpty || center != nil),
              !name.isEmpty, zoomRange.lowerBound >= 0, zoomRange.upperBound <= 22,
              Self.isValidTemplate(template) else { return nil }
        self.id = UUID()
        self.name = name
        self.template = template
        self.scheme = scheme
        self.attribution = attribution.trimmingCharacters(in: .whitespacesAndNewlines)
        self.minZoom = zoomRange.lowerBound
        self.maxZoom = zoomRange.upperBound
        self.center = center
    }

    private static func parseCenter(_ text: String) -> Center? {
        let values = text.split(separator: ",", omittingEmptySubsequences: false)
        guard values.count == 2,
              let latitude = Double(values[0].trimmingCharacters(in: .whitespaces)),
              let longitude = Double(values[1].trimmingCharacters(in: .whitespaces)),
              (-85.0511288...85.0511288).contains(latitude), (-180...180).contains(longitude) else { return nil }
        return Center(latitude: latitude, longitude: longitude)
    }

    static func isValidTemplate(_ template: String) -> Bool {
        guard template.utf8.count <= 4096, !template.contains("\\"), !template.contains(where: \.isWhitespace),
              let separator = template.range(of: "://"),
              template[..<separator.lowerBound].lowercased() == "https" else { return false }
        let authority = template[separator.upperBound...].prefix { !"/?#".contains($0) }
        guard !authority.contains("{"), !authority.contains("}") else { return false }
        var example = template
        for token in ["{z}", "{x}", "{y}"] {
            guard example.contains(token) else { return false }
            example = example.replacingOccurrences(of: token, with: "0")
        }
        guard !example.contains("{"), !example.contains("}"),
              let url = URLComponents(string: example),
              let host = url.host, !host.isEmpty,
              url.user == nil, url.password == nil, url.fragment == nil else { return false }
        return true
    }

    func styleJSON() throws -> String {
        guard Self.isValidTemplate(template), (0...22).contains(minZoom),
              (minZoom...22).contains(maxZoom) else { throw URLError(.badURL) }
        var source: [String: Any] = [
            "type": "raster",
            "tiles": [template],
            "tileSize": 256,
            "minzoom": minZoom,
            "maxzoom": maxZoom,
            "scheme": scheme.rawValue,
        ]
        // MapLibre accepts HTML in attribution. Treat user-entered attribution as text.
        if !attribution.isEmpty {
            source["attribution"] = attribution.replacingOccurrences(of: "&", with: "&amp;")
                .replacingOccurrences(of: "<", with: "&lt;")
                .replacingOccurrences(of: ">", with: "&gt;")
        }
        let style: [String: Any] = [
            "version": 8,
            "sources": ["custom-raster": source],
            "layers": [
                ["id": "background", "type": "background", "paint": ["background-color": "#dbe9ee"]],
                ["id": "custom-raster", "type": "raster", "source": "custom-raster"],
            ],
        ]
        return String(decoding: try JSONSerialization.data(withJSONObject: style), as: UTF8.self)
    }
}
#endif
