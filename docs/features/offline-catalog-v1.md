# Portable offline map catalog v1

The catalog is a JSON object with `schemaVersion: 1`, a `generatedAt` timestamp, and a `regions` array. Each region has a unique `id`, human-readable `name`, `bounds` in west/south/east/north longitude/latitude order, and `archive` with `url`, `bytes`, `sha256` and `attribution`. The archive is a PMTiles v3 base vector map with a compatible Protomaps layer schema. The SHA-256 is lowercase hex and the byte length is exact. The URL is HTTPS. A locally imported file can be verified against a separately selected integrity record with the same byte count and digest.

A production publisher is responsible for the catalog and archive origin. The integrity record checks the bytes received against the selected record. Publisher authenticity, trust policy and signatures are separate release gates. No candidate or unpublished region can be advertised as downloadable.

## Generate, verify, and publish

Use Python 3.11 or later, Bun, and Go PMTiles 1.31.2. Download the state-and-equivalent boundary KML ZIP, pick a retained Protomaps build, and choose the exact HTTPS directory for this release. Use an immutable release directory so an older installed catalog continues to resolve its assets. [Census boundary files](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.2025.html) · [Protomaps builds and retention](https://docs.protomaps.com/basemaps/downloads)

```sh
python3 scripts/offline-maps/build-us-catalog.py census-states-2025.zip 20261128 /output/us-z10 https://maps.example.com/releases/us-z10 --max-zoom 10
bun scripts/offline-maps/verify-catalog-release.ts /output/us-z10/catalog.json
```

Resume an interrupted build with the same arguments and `--resume`. Completed shards are checked against their original size and hash before reuse. Partial runs do not write a catalog. A retained planet file can be supplied with `--local-planet`, and `--regions` selects a subset for regional validation. Use a retained, hash-verified upstream file for durable production reproduction. The generator handles Alaska's east-longitude Aleutian polygons separately so clients never need an archive envelope spanning the antimeridian.

Upload the files beneath `archives/` at the configured origin first. Object names carry their content hash so releases can reuse identical objects. Verify the origin serves range responses for every catalog entry before copying `catalog.json` into the release directory.

```sh
bun scripts/offline-maps/verify-catalog-release.ts /output/us-z10/catalog.json https://maps.example.com/releases/us-z10
```

The November 28, 2026 upstream build yielded 57 verified shards: all 50 states, D.C., American Samoa, Guam, the Northern Mariana Islands, Puerto Rico and the U.S. Virgin Islands. The overview through zoom 8 took 120,333,898 bytes across the archives. The zoom 10 version took 485,188,190 bytes. These are actual archive sizes from staging. Separate zoom 14 archives were built for Colorado (250,889,482 bytes) and Utah (133,499,504 bytes). Terrain and imagery require separate packages. No PackRat-hosted origin is wired to the clients for these staged artifacts. For a network-free transfer, copy a file from `archives/` along with the matching region JSON in `import-receipts/` and select both in PackRat. The receipt SHA-256 matches the archive filename.

## Separate outdoor reference overlays

```sh
python3 scripts/offline-maps/build-outdoor-overlay.py mvum /output/mvum.geojson --bounds=-105.82,39.78,-105.18,40.31
python3 scripts/offline-maps/build-outdoor-overlay.py mvum /output/moab-mvum.geojson --bounds=-110.25,38.25,-109.25,39.05
python3 scripts/offline-maps/build-outdoor-overlay.py blm-land /output/land.geojson --bounds=-110.25,38.25,-109.25,39.05
python3 scripts/offline-maps/build-outdoor-overlay.py blm-camping /output/camping.geojson --bounds=-110.25,38.25,-109.25,39.05
```

These are separate GeoJSON references with retrieval dates, original identifiers and source URLs. Query bounds select intersecting features and can include geometry beyond the selection. BLM land polygons use a 0.0002-degree generalization request for compact reference rendering. [ArcGIS query semantics](https://developers.arcgis.com/rest/services-reference/query-feature-service-layer-.htm) The builder rejects incomplete service pages. The Front Range extract returned 628 MVUM lines. The Moab extract returned six surface-management features and 39 campground or campsite points, including one agency-classified primitive campsite. Surface management does not establish access. Listed recreation points do not establish current availability or surrounding dispersed-camping permission. Validated access and closure rules remain required for routing. [USFS MVUM layer](https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_MVUM_02/MapServer) · [BLM recreation layer](https://gis.blm.gov/natl/rest/services/recreation/BLM_Natl_Recs_pts/FeatureServer) · [BLM SMA layer](https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/Natl_BLM_SMA/FeatureServer)

The builder streams verified pages into a temporary file and replaces the destination when the export completes. It retries transient HTTP and connection failures. Use smaller bounds for mobile GeoJSON imports, which currently accept documents up to 16 MiB on iOS. The Colorado and Utah state-envelope extracts exceed that limit and are staging inputs for tiled overlays. Envelope extracts can include features in neighboring states.

## Build and verify a local walking graph

Install the Valhalla CLI, or use the official `pyvalhalla==3.9.3` wheel where available. Use a dated OSM PBF and a new output directory. With `--smoke`, the Python bindings load the produced tar archive directly and verify a pedestrian route without an HTTP service. [Valhalla graph tooling](https://valhalla.github.io/valhalla/mjolnir/getting_started_guide/) · [Python bindings](https://valhalla.github.io/valhalla/README_python/)

```sh
python3 scripts/offline-maps/build-walking-graph.py utah-261128.osm.pbf /output/utah-walking --source https://download.geofabrik.de/north-america/us/utah/utah-261128.osm.pbf --smoke=38.5733,-109.5498,38.5793,-109.5506
```

The November 28 Utah source produced a 304,394,240-byte graph. The local Moab walking check returned a 0.754 km route. The build emits a graph tar and a receipt with source and output digests. This workflow validates a pedestrian query locally. It leaves client embedding, regional graph stitching, terrain and motorized guidance with effective restrictions as separate delivery gates. The graph includes upstream OSM routing details. It does not establish current motorized authorization.

## BLM camping reference layers

Generate separate nationwide-source snapshots with the overlay builder. Counts describe the records exposed by each agency service, which can vary by state and field office.

```sh
python3 scripts/offline-maps/build-outdoor-overlay.py blm-camping /output/blm-camping.geojson --bounds=-180,-90,180,90
python3 scripts/offline-maps/build-outdoor-overlay.py blm-campground-boundaries /output/blm-campground-boundaries.geojson --bounds=-180,-90,180,90
```

The November 29, 2026 local snapshot returned 583 campgrounds, 1,462 developed campsite points, 1,386 primitive campsite points, and 240 separately published campground footprints. Every feature keeps its source layer, original identifier, and type. [BLM national recreation points](https://gis.blm.gov/natl/rest/services/recreation/BLM_Natl_Recs_pts/FeatureServer) · [BLM national recreation polygons](https://gis.blm.gov/natl/rest/services/recreation/BLM_Natl_Recs_poly/FeatureServer/0)

The surface management layer remains separate. Dispersed-camping permission, signed local orders, seasonal closures, and vehicle approach rules require a current source for the specific place. For example, the Moab Field Office publishes corridors where camping is limited to designated sites. [BLM camping guidance](https://www.blm.gov/programs/recreation/camping) · [Utah field-office guidance](https://www.blm.gov/programs/recreation/recreation-activities/utah)

## Bring your own map server

Publish a catalog and PMTiles archives over trusted HTTPS and use the PackRat catalog importer. The server can be on a local network if the phone can resolve the hostname, reach it, and validate its TLS certificate. Installed archives render independently of the server.

For live browsing, an XYZ source provides a raster `/{z}/{x}/{y}.png`-style URL. Select TMS if the server numbers rows from the bottom. A vector TileJSON feed also needs a style that matches its source-layer schema. Live sources require a reachable server each time uncached tiles are requested. [MapLibre source specification](https://maplibre.org/maplibre-style-spec/sources/)
