# PackRat MapLibre pilot

These development harnesses exercise direct local PMTiles reads in MapLibre Native without adding a dependency to either store app. The raster test packages PackRat's small synthetic Boulder tile with a shared day and night style. Its green surface, route and waypoint are deliberately synthetic. The vector trial uses local roads, trails, land cover and waterways from a Protomaps extract, with OpenStreetMap attribution.

- [iOS setup and verification](ios/README.md)
- [Android setup and verification](android/README.md)
- [CarPlay and Android Auto integration](../../docs/research/maplibre-projection-integration.md)

## Build a regional test archive

Install the Go PMTiles CLI v1.31.2 and put it on the path. Choose a mounted output directory and a build date from the Protomaps catalog. The command creates a new output subdirectory, downloads the Boulder cutout and writes an integrity and provenance receipt. Protomaps retains daily builds for a limited time, so select another published build if the example date has expired. To repeat a build from a retained full planet archive, pass its local path as the optional third argument. The date must identify that archive’s original upstream build. The written receipt pins the exact source URL and preserves the requested coverage. Low-zoom tiles can extend beyond the requested bounds. [Basemap catalog and retention](https://docs.protomaps.com/basemaps/downloads)

```sh
bun scripts/offline-maps/build-boulder-pilot.ts /path/to/output 20261128
bun test scripts/offline-maps
```

The November 28 extract produced 248 tiles through zoom 14, 2,995,713 bytes, and SHA-256 `2a680be3b4db8be6d0df88b41a3ceca0b2339fa1116870fc5df67d97db69592e`. The command uses Protomaps' structure verifier and treats its logged `Invalid:` reports as failures. The receipt is local pilot evidence. Publication still needs the catalog trust model and data ingest gates in #3058. Preserve visible OpenStreetMap and ESA WorldCover (CC BY 4.0) attribution wherever the optional archive and its land-cover layer are used. [Upstream data and attribution terms](https://github.com/protomaps/basemaps/blob/main/LICENSE_DATA.md)

The vector trial styles geometry at street and trail zoom. Bundled font and sprite support, valid public-land and camping layers, regional terrain, production app integration and offline routing remain distinct verification steps. Progress is tracked under [#3059](https://github.com/PackRat-AI/PackRat/issues/3059).
