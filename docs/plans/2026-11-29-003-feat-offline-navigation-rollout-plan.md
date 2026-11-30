---
title: Deliver PackRat offline navigation across the shipping apps
type: feat
status: active
date: 2026-11-29
---

# PackRat offline navigation rollout

Continue #1810 and its six tracked streams. The synthetic and Boulder proofs in #3064 and #3065 establish the baseline. Production acceptance is an end-to-end nationwide library and offline guidance inside the existing iOS and Android listings, with their native vehicle surfaces. Independently publishable implementation increments share this plan and tracker.

## Settled decisions

- User-directed: use MapLibre as the independent renderer. Keep the current Mapbox flows available while equivalent local flows are validated.
- User-directed: keep the current iOS and Android listings and identities. Use native projection integrations. Consider migration of the Android phone UI to Compose if Expo demonstrably blocks the same implementation.
- User-directed: support substantial coverage without artificial library limits. Real device capacity and source rights govern what is available.
- User-directed: hiking, backpacking, camping, off-roading and overlanding are part of PackRat's shared trip experience. Keep access and camping assertions separate from ownership.

## Work and verification

| Unit | Deliverable | Depends on | Acceptance |
| --- | --- | --- | --- |
| U1 | Portable catalog and nationwide tiling/publishing workflow | Renderer proofs | Manifest includes exact bytes, checksums, bounds and provenance. Repeated ingestion is deterministic. Contiguous US, Alaska, Hawaii and eligible territories are represented. Nationwide installs resolve all published base shards. Validate range delivery and updates. |
| U2 | iOS archive library and rendering in Swift app | U1 catalog | Verified local imports/downloads, cancellation, recovery, sizing, saved trip overlay and native local fonts. Test old-version retention and simulator/device airplane mode. |
| U3 | Android archive library and rendering in Expo app | U1 catalog | Same observable acceptance as iOS, plus app-scoped and supported removable storage and app kill/restart. |
| U4 | Sources, terrain, camping, query and trip guidance | U1–U3 | Separately updated imagery, contour, stage and legal overlays, source/license records. Offline destination search and route recording. Validate current and stale restrictions and retained recording. |
| U5 | Offline routing and nationwide performance | U1–U4 | Driving and walking legs, closure and vehicle restrictions, safe disconnection behavior, representative tablets/head units, benchmark 25 GiB and 100+ GiB libraries. |
| U6 | CarPlay and Android Auto on the existing listings | Early host work parallel, release depends on U4–U5 | Native scene and service, independent map surfaces, signed host discovery, template-compliant guidance, testing on real hardware and approval. |

The first production changes target catalog/publish tooling, the reachable mobile offline library flows, and projection scaffolding that remains off in release builds until verified. The contract in [portable catalog v1](../features/offline-catalog-v1.md) is shared across those changes. Keep later U4–U6 acceptance open until supporting source data, signed release entitlement and physical device evidence exist. Never mark an unfinished milestone complete on the strength of a pilot.

## Execution profile

Base production work on the renderer PR until it lands. Review and verify the actual Android and iOS app entry points where dependencies permit. Track host approval and dataset publication as external gates with the precise evidence still needed, while continuing independent implementation.
