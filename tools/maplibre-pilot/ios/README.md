# MapLibre iOS simulator pilot

This XcodeGen harness is a development tool with its own local bundle identifier. It bundles the pilot's shared day and night styles and the synthetic Boulder PMTiles fixture. It does not link into PackRat's shipping Swift target. Both styles read the same archived raster and draw the inline synthetic route and waypoint over it. The MapLibre network session rejects HTTP and HTTPS before the first map view is constructed. The simulator's system network settings can remain unchanged.

From the repository root, choose the simulator UDID and a build directory on the appropriate volume:

```sh
xcrun simctl list devices available
pilot_device=YOUR_SIMULATOR_UDID
pilot_build=/absolute/path/to/build-directory
pilot_screens=$(mktemp -d /tmp/packrat-maplibre-XXXXXX)
xcodegen generate --spec tools/maplibre-pilot/ios/project.yml
xcrun simctl bootstatus "$pilot_device" -b
xcodebuild \
  -project tools/maplibre-pilot/ios/PackRatMapLibrePilot.xcodeproj \
  -scheme PackRatMapLibrePilot \
  -destination "platform=iOS Simulator,id=$pilot_device" \
  -derivedDataPath "$pilot_build/DerivedData" \
  -clonedSourcePackagesDirPath "$pilot_build/SourcePackages" \
  CODE_SIGNING_ALLOWED=NO build
xcrun simctl install "$pilot_device" \
  "$pilot_build/DerivedData/Build/Products/Debug-iphonesimulator/PackRatMapLibrePilot.app"
xcrun simctl launch "$pilot_device" app.packrat.dev.maplibre-pilot
xcrun simctl io "$pilot_device" screenshot "$pilot_screens/day.png"
xcrun simctl terminate "$pilot_device" app.packrat.dev.maplibre-pilot
xcrun simctl launch "$pilot_device" app.packrat.dev.maplibre-pilot --night
xcrun simctl io "$pilot_device" screenshot "$pilot_screens/night.png"
cp "$pilot_screens/day.png" "$pilot_screens/night.png" "$pilot_build/"
```

Pan across the tile edge to distinguish the rectangular archive raster from the style background. Use the Day and Night control to switch styles with the same camera. The synthetic geometry demonstrates the raster-plus-overlay path. Production vector labels, offline glyphs and sprites, downloaded regional data, navigation and CarPlay remain separate acceptance checks.

## Optional Boulder vector archive

Use a locally generated Boulder PMTiles extract compatible with the shared Protomaps vector layer schema. The vector archive remains outside the signed bundle and repository. After installing the pilot, stop it and place the archive in its simulator data container.

```sh
pilot_archive=/absolute/path/to/boulder.pmtiles
pilot_container=$(xcrun simctl get_app_container "$pilot_device" app.packrat.dev.maplibre-pilot data)
mkdir -p "$pilot_container/Documents"
cp "$pilot_archive" "$pilot_container/Documents/boulder.pmtiles"
xcrun simctl launch "$pilot_device" app.packrat.dev.maplibre-pilot --vector
xcrun simctl io "$pilot_device" screenshot "$pilot_screens/vector.png"
cp "$pilot_screens/vector.png" "$pilot_build/"
```

On iOS 26.5 in the iPhone 17 Pro simulator, MapLibre 7.1.0 drew the bundled raster, route and waypoint in both styles. It also drew Boulder roads, paths, water and landcover from the locally staged vector archive. The renderer's HTTP and HTTPS requests were blocked for all three launches. The transport restriction is at the renderer session level. System airplane mode, physical radio behavior and production asset delivery have separate verification gates.
