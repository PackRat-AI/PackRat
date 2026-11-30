# PackRat Android Auto connection preview

This local Expo module adds a native `CarAppService` to the existing PackRat Android app. It creates its first Car App Library template without a React context or a Metro server. The preview confirms a connection and reports that no trip is active.

From the repository root, build an opt-in development APK:

```sh
ORG_GRADLE_PROJECT_packratCarPreview=true bun android
```

The Gradle property adds the service, discovery descriptor, source files, and AndroidX Car App Library dependencies only to the debug variant. Ordinary debug builds and release variants omit them. For host discovery, use Android Auto developer mode with a compatible phone and the [Desktop Head Unit](https://developer.android.com/training/cars/testing/dhu). The service validates callers using the Car App Library's template renderer permission and sample host signing allowlist.

## Verification

- Expo Modules Autolinking 58.0.16, the repository lockfile version, resolved the Android Gradle project from `apps/expo/modules`. There is no registered JavaScript-bridge module.
- The same service, manifest and resources compiled in a minimal Android Gradle Plugin 8.9.3 control host with AndroidX Car App Library 1.7.0. The opted-in control APK advertised the navigation service. Package Manager on a Pixel 8 API 35 emulator resolved it via the navigation category. The disabled debug and opted-in release manifests omit the service and car descriptor.
- The emulator has the Android Auto stub package. Actual host binding, surface rendering, route handoff, and a signed Play-distributed build require separate validation. See [vehicle projection integration](../../../../docs/research/maplibre-projection-integration.md).
