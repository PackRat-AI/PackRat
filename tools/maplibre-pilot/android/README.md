# Android MapLibre Native pilot

This local dev harness uses MapLibre Native Android GLES 11.13.5 and the same PMTiles fixture and styles as the iOS harness. It copies the fixture to app-private storage and references its absolute `pmtiles://file://` URI from the style. The merged APK explicitly removes the library's Internet permission.

## Build and run

Use JDK 17, Gradle 8.11.1 and Android SDK Platform 35. Run from this directory with `ANDROID_HOME` set to the SDK and `GRADLE_USER_HOME` pointing to your Gradle cache.

```sh
gradle assembleDebug lintDebug
adb install -r build/outputs/apk/debug/PackRatMapLibrePilot-debug.apk
adb shell am start -S -W -n com.packrat.maplibrepilot/.PilotActivity
```

On an emulator, enable airplane mode with Wi-Fi and mobile data disabled before a cold launch. The first style draws a synthetic raster tile, polyline and point. The top-right button switches palettes without moving the camera. Use `adb logcat -d -s PackRatMapLibrePilot` for style-load diagnostics.

The optional vector comparison builds with a verified Boulder archive produced by [the pilot extraction command](../../../scripts/offline-maps/build-boulder-pilot.ts) at a local path. An ordinary build packages only the checked-in synthetic fixture.

```sh
gradle -PpilotVectorArchive=/absolute/path/to/boulder.pmtiles assembleDebug lintDebug
adb install -r build/outputs/apk/debug/PackRatMapLibrePilot-debug.apk
adb shell am start -S -W -n com.packrat.maplibrepilot/.PilotActivity --ez vector true
```

## Verification

Built and linted successfully with Temurin 17.0.19, Gradle 8.11.1 and Android Gradle Plugin 8.9.3. Ran on a read-only Pixel 8 API 35 emulator with airplane mode enabled and Wi-Fi and mobile data disabled. Observed the colored raster and overlaid track and marker in both shared themes. A separate cold launch loaded the 2.9 MiB Boulder extract and rendered roads, water and trails. `aapt dump permissions` confirmed the final APK lacked the Internet permission. The vector comparison uses a local style without labels. Fonts, sprite packaging, the Expo integration, download lifecycle and head-unit projection need separate trials.

[MapLibre Native Android PMTiles documentation](https://github.com/maplibre/maplibre-native/blob/main/platform/android/docs/data/PMTiles.md)
