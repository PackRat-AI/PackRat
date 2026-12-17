---
title: Start the PackRat offline mapping foundation
type: feat
status: active
date: 2026-11-29
---

# Start the PackRat offline mapping foundation

PackRat can already save Mapbox regions on Swift and Android. Larger, portable libraries need a distribution path independent of the current tile cache. Preserve the current download and trip flows while proving archive verification from producer to recipient.

## Requirements

- R1. Inspect existing implementations and reference products, record evidence and gaps, and link follow-up work to #1810.
- R2. Trial PMTiles v3 and MapLibre Native using an independently built regional archive. Treat rendering, glyphs, styles and platform file access as separate promotion gates.
- R3. Provide a runnable archive integrity proof of concept for a generated archive and a received copy, including same-length corruption and truncation rejection. Stream large files with bounded memory.
- R4. Keep access and camping assertions separate from land ownership and trail geometry. Shipping an access layer requires evidence and source dates.
- R5. Preserve user-controlled downloads and size choices. Evaluate full geographic coverage as a set of layers and immutable shards.

## Key technical decisions

- Use one portable PMTiles file per pilot layer and shard. Introduce a small integrity record for the proof of concept. Versioned catalogs, signatures and publisher identity belong to the installer workstream.
- Target the `development` branch to audit the current offline feature. Keep the pilot out of release clients until local rendering and storage tests pass on both.
- Keep PostGIS and existing imports for discovery and upstream enrichment. Save map sources, routes, access assertions and destination search as separate products with independent update schedules.

## Implementation units

### U1. Archive integrity proof of concept

Add a Bun script under `scripts/offline-maps/` which accepts a local PMTiles v3 archive. Inspection outputs JSON with format, exact byte length and SHA-256. Verification takes that record and a received file, failing with a nonzero exit on an invalid record, archive header or mismatch. Validate the header as a format check and use the reference PMTiles verifier for deep structure. Tests exercise valid input, malformed records, truncated headers and archives, corrupt same-size copies and size values beyond 4 GiB. Run the tool against an independently generated fixture and capture its results.

### U2. Audit and integration roadmap

Write a repo audit and architecture notes under `docs/research/`, linked to the app comparison, data analysis and platform analysis. Record priority, acceptance tests, dependencies and measured versus proposed targets. Publish one tracking parent or use #1810 where appropriate, with scoped issues for the next independently executable milestones. Update current research coverage and verification limits in the PR.

## Execution profile

One PR containing the pilot tooling and research. U1 and U2 can proceed independently. Native renderer trials use the U1 artifact and follow in separately reviewable platform branches. The first map pilot can ship after licensing review, airplane-mode render and recovery verification. Routing follows access validation, and automotive work follows stable guidance and measurement on relevant hardware.
