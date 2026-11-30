# PackRat CarPlay offline map scene

`PackRatCarPlaySceneDelegate` prepares a CarPlay map window with an Offline Maps template. Selecting a previously verified archive opens a separate MapLibre view using PackRat's local archive and shared vector style. The scene does not depend on the phone's map view being open.

The delegate is compiled for iOS. The current app does not register it or request an unapproved entitlement.

## Activate in a provisioned build

1. Request the CarPlay navigation capability for the existing PackRat app identity. Obtain profiles that include `com.apple.developer.carplay-maps` for the app IDs to be tested.
2. In the provisioned configuration, use XcodeGen's iOS entitlements and scene manifest in `apps/swift/project.yml`. Add `com.apple.developer.carplay-maps` and a `CPTemplateApplicationSceneSessionRoleApplication` configuration. Set the scene class to `CPTemplateApplicationScene` and delegate class to `$(PRODUCT_MODULE_NAME).PackRatCarPlaySceneDelegate`. Preserve the phone scene configuration.
3. Regenerate and build `PackRat-iOS`. Confirm the entitlement in the signed application and test CarPlay Simulator and a physical head unit. Install an archive on the phone, then exercise the map library with the phone UI closed, reconnect and repeat with network unavailable. Test unavailable archives and active trip handoff before release.

Apple controls entitlement approval and requires a matching profile. [CarPlay preparation](https://developer.apple.com/documentation/carplay/preparing-your-ios-app-for-carplay-development) · [Scene and window setup](https://developer.apple.com/documentation/carplay/building-your-apps-initial-carplay-interface)

The scene and its archive dependency type-checked for the ARM64 iOS simulator against the iOS SDK and MapLibre 7.1.0. It did not connect to a CarPlay host. Route guidance and supported templates for active trip maneuvers are tracked in [#3063](https://github.com/PackRat-AI/PackRat/issues/3063).
