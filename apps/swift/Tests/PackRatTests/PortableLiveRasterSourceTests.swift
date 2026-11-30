#if os(iOS)
import Foundation
import Testing
@testable import PackRat

@Suite("Portable live raster sources")
struct PortableLiveRasterSourceTests {
    @Test func rejectsInvalidOrInsecureTemplates() {
        let invalid = [
            "http://tiles.local/{z}/{x}/{y}.png",
            "https://name:secret@tiles.local/{z}/{x}/{y}.png",
            "https://{z}.tiles.local/{x}/{y}.png",
            "https://tiles.local/{z}/{x}.png",
            "https://tiles.local/{z}/{x}/{y}.png#{x}",
            "https://tiles.local/{z}/{x}/{y}/{other}.png",
        ]
        for template in invalid {
            #expect(!PortableLiveRasterSource.isValidTemplate(template))
        }
    }

    @Test func restoresLanSourceAndBuildsAVectorFreeRasterStyle() throws {
        let url = "https://tiles.local:8443/tiles/{z}/{x}/{y}.png"
        let source = try #require(PortableLiveRasterSource(
            name: "Home maps", template: url, scheme: .tms, attribution: "Topo & <roads>",
            zoomRange: 6...16, centerText: "40.01, -105.27"
        ))
        let restored = try JSONDecoder().decode(PortableLiveRasterSource.self, from: JSONEncoder().encode(source))
        #expect(restored.id == source.id)
        #expect(restored.center?.longitude == -105.27)
        let data = Data(try restored.styleJSON().utf8)
        let style = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let sources = try #require(style["sources"] as? [String: [String: Any]])
        let raster = try #require(sources["custom-raster"])
        #expect(raster["tiles"] as? [String] == [url])
        #expect(raster["scheme"] as? String == "tms")
        #expect(raster["minzoom"] as? Int == 6)
        #expect(raster["maxzoom"] as? Int == 16)
        #expect(raster["attribution"] as? String == "Topo &amp; &lt;roads&gt;")
        #expect(sources.count == 1)
    }
}
#endif
