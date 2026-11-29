---
title: Prove local MapLibre rendering on both mobile platforms
type: feat
status: active
date: 2026-11-29
---

# Prove local MapLibre rendering on both mobile platforms

Build the first implementation slice of #3059 on top of the archive fixture and verifier in #3064. Package a synthetic PMTiles archive and shared local style inside isolated development harnesses. Both shipping PackRat apps retain their existing offline flows during the trial.

## Requirements

- Render the same installed archive using direct MapLibre Native file sources on Android and iOS. Exercise a local overlay so the trial can distinguish a drawn map from a blank canvas or a failed tile source.
- Keep both publication identities. Projection is a separate presentation in each shipping app. Android uses a native Car App Library service alongside Expo as its first integration path. Revisit Jetpack Compose migration if verified blockers make that integration impractical.
- Keep MapLibre dependency and build changes isolated from production while validating SDK and renderer behavior.
- Track subsequent vector glyph and sprite, real regional data, installer, outdoor routing and projection gates under #1810.

## Implementation units

- U1. Create shared day/night and vector styles, a reproducible Boulder cutout command, the fixture contract and shared asset checks. Document verification and projection integration. Use the existing Boulder synthetic raster and an explicit synthetic track and point overlay.
- U2. Add an XcodeGen-generated Swift iOS dev harness using MapLibre Native. Copy local resources as required, resolve the archive URL, render the shared style and run an iOS simulator smoke test if available.
- U3. Add a native Android dev harness with a MapLibre SDK release supporting local PMTiles. Resolve the archive URI from app storage and run an emulator smoke test with radios disabled if available. Assess the native Expo service integration separately from phone rendering.
- U4. Review and open the dependent pilot PR against the foundation branch while #3064 remains open. Report actual platform findings and any blocked verification.

## Verification

Static shared asset validation plus real clean builds where tools and dependencies are accessible. For each platform run, record a screenshot or UI evidence showing the raster and overlay, network configuration, path form and SDK version. Distinguish synthetic-raster evidence from production vector labels, routing and projected navigation. No production store submission is part of this unit.
