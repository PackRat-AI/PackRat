# Monorepo Dependency Policy

How PackRat decides where a shared dependency version lives. Three primitives, three jobs — pick by **what kind of thing** the dependency is, not by habit.

| Primitive | Use when | What it does | Visible where |
|---|---|---|---|
| **Workspace** (`workspace:*`) | It's code we author | Resolves to the in-repo package; one canonical copy | Each consumer's `package.json` |
| **Catalog** (`catalog:`) | Multiple workspaces declare the **same direct dep** and must agree on its version | Names one version centrally; consumers write `catalog:` | Every consumer site + root `catalog` |
| **Overrides** | We must force a **transitive** we don't declare (security pin, broken upstream range, a fork) | Forces a version across the **entire** tree, including transitives | Root `package.json` only — invisible at consumer sites |

## The rule

1. **Is it code we author?** → make it a **workspace**.
2. **Do multiple workspaces declare it directly, and must they agree** (shared framework, type-coupled client/server, single-copy invariant)? → **`catalog:`**.
3. **Are we forcing a _transitive_ we don't declare** (CVE patch, a broken upstream pin, a fork build)? → **`overrides`** — and document it in the registry below.
4. **None of the above** (single workspace, ordinary direct dep)? → just declare it directly. No catalog, no override.

**Corollary — overrides are an escape hatch, not a version-alignment tool.** If you reach for an override to make two *workspaces* agree on a *direct* dep, you've picked the wrong primitive — that's catalog's job. Overrides exist for what catalog can't reach: transitives and forks.

## Why overrides are documented here, not in `package.json`

`package.json` is strict JSON and cannot carry comments, so an override's rationale has nowhere to live next to it. Every root `overrides` entry must therefore be justified in the **override registry** below: why it exists and the condition under which it can be removed. The `check:overrides` lint (`scripts/lint/no-undocumented-overrides.ts`) enforces this — it fails CI if a root override has no registry entry, or if a registry entry references an override that no longer exists.

## Override registry

Each surviving root override and why it's load-bearing:

- **`react`** — React must resolve to a single copy across React Native, the web apps, and admin. `react-dom`, `react-native`, and essentially every UI library pull `react` transitively; two copies produce "invalid hook call" failures. The override forces one version across all those transitive requirers — a job `catalog:` (direct declarations only) cannot do. Removable once a single transitive `react` is guaranteed without forcing.

The block below is the **authoritative, machine-checked** form of the registry. The `check:overrides` lint parses the single fenced ```json block that follows this heading. Contract: keys are the exact package names that appear in root `overrides`; each value has non-empty `reason` and `removeWhen` string fields. Keep this block in sync with the root `overrides` block — adding an override without a matching entry here (or vice versa) fails the lint.

```json
{
  "@modelcontextprotocol/sdk": {
    "reason": "Security patch: agents 0.13 pins its own @modelcontextprotocol/sdk 1.29.0, which has known high-severity advisories and, as a second copy, breaks McpAgent typing in packages/mcp. Forces one patched 1.32.3+ copy.",
    "removeWhen": "packages/mcp moves to an agents release whose pinned SDK is 1.32.0 or later."
  },
  "@sinclair/typebox": {
    "reason": "Pins the Elysia/OpenAPI transitive schema package to a version compatible with the API route typing and generated OpenAPI surface.",
    "removeWhen": "Elysia and its plugins converge on a compatible typebox range without an override."
  },
  "axios": {
    "reason": "Security patch: forces the transitive axios to a release at or above 1.20.0, fixing prototype pollution, ReDoS, proxy bypass, without a major-version jump.",
    "removeWhen": "Every package that pulls axios transitively resolves 1.20.0 or later on its own (check with bun audit)."
  },
  "browserslist": {
    "reason": "Security patch: forces the transitive browserslist to a release at or above 4.28.7, fixing unbounded memory growth, without a major-version jump.",
    "removeWhen": "Every package that pulls browserslist transitively resolves 4.28.7 or later on its own (check with bun audit)."
  },
  "compression": {
    "reason": "Security patch: forces the transitive compression to a release at or above 1.8.2, fixing memory-leak DoS, without a major-version jump.",
    "removeWhen": "Every package that pulls compression transitively resolves 1.8.2 or later on its own (check with bun audit)."
  },
  "cross-spawn": {
    "reason": "Security patch: forces the transitive cross-spawn to a release at or above 7.1.1, fixing command injection on Windows, without a major-version jump.",
    "removeWhen": "Every package that pulls cross-spawn transitively resolves 7.1.1 or later on its own (check with bun audit)."
  },
  "devalue": {
    "reason": "Security patch: forces the transitive devalue to a release at or above 5.9.3, fixing typed-array allocation bypass, without a major-version jump.",
    "removeWhen": "Every package that pulls devalue transitively resolves 5.9.3 or later on its own (check with bun audit)."
  },
  "elysia": {
    "reason": "Keeps Elysia and plugin transitives on the 1.4 line used by the Cloudflare Worker API until plugin ranges catch up together.",
    "removeWhen": "All Elysia plugins used by packages/api accept the same current Elysia range without forcing."
  },
  "expo-sqlite": {
    "reason": "Forces the Expo SDK 55-compatible sqlite package across Jotai/SQLite storage consumers and transitive Expo modules.",
    "removeWhen": "Expo SDK and dependent packages resolve expo-sqlite to the SDK-compatible version without an override."
  },
  "fast-uri": {
    "reason": "Security patch: forces the transitive fast-uri to a release at or above 3.1.7, fixing SSRF and host confusion, without a major-version jump.",
    "removeWhen": "Every package that pulls fast-uri transitively resolves 3.1.7 or later on its own (check with bun audit)."
  },
  "fast-xml-parser": {
    "reason": "Security patch: forces the transitive fast-xml-parser to a release at or above 4.5.5, fixing entity encoding bypass, entity expansion, without a major-version jump.",
    "removeWhen": "Every package that pulls fast-xml-parser transitively resolves 4.5.5 or later on its own (check with bun audit)."
  },
  "follow-redirects": {
    "reason": "Security patch: forces the transitive follow-redirects to a release at or above 1.16.2, fixing credential leak on cross-origin redirect, without a major-version jump.",
    "removeWhen": "Every package that pulls follow-redirects transitively resolves 1.16.2 or later on its own (check with bun audit)."
  },
  "form-data": {
    "reason": "Security patch: forces the transitive form-data to a release at or above 4.0.6, fixing CRLF injection, without a major-version jump.",
    "removeWhen": "Every package that pulls form-data transitively resolves 4.0.6 or later on its own (check with bun audit)."
  },
  "ip-address": {
    "reason": "Security patch: forces the transitive ip-address to a release at or above 10.3.1, fixing leading-zero octet decoding, without a major-version jump.",
    "removeWhen": "Every package that pulls ip-address transitively resolves 10.3.1 or later on its own (check with bun audit)."
  },
  "node-forge": {
    "reason": "Security patch: forces the transitive node-forge to a release at or above 1.4.1, fixing TLS record DoS, without a major-version jump.",
    "removeWhen": "Every package that pulls node-forge transitively resolves 1.4.1 or later on its own (check with bun audit)."
  },
  "proxy-addr": {
    "reason": "Security patch: forces the transitive proxy-addr to a release at or above 2.0.8, fixing IP spoofing via IPv4-mapped IPv6, without a major-version jump.",
    "removeWhen": "Every package that pulls proxy-addr transitively resolves 2.0.8 or later on its own (check with bun audit)."
  },
  "react": {
    "reason": "Unifies the many transitive react copies (react-dom, react-native, every UI library) into one version; two copies cause invalid-hook-call failures. catalog: governs direct declarations only, so it cannot force the transitive requirers.",
    "removeWhen": "A single transitive react version is guaranteed across RN + web + admin without forcing."
  },
  "shell-quote": {
    "reason": "Security patch: forces the transitive shell-quote to a release at or above 1.8.5, fixing newline escaping, quadratic parse, without a major-version jump.",
    "removeWhen": "Every package that pulls shell-quote transitively resolves 1.8.5 or later on its own (check with bun audit)."
  },
  "source-map-js": {
    "reason": "Security patch: forces the transitive source-map-js to a release at or above 1.2.2, fixing event-loop DoS, without a major-version jump.",
    "removeWhen": "Every package that pulls source-map-js transitively resolves 1.2.2 or later on its own (check with bun audit)."
  },
  "vite": {
    "reason": "Security patch: forces the transitive vite to a release at or above 6.4.6, fixing dev-server remote code execution, without a major-version jump.",
    "removeWhen": "Every package that pulls vite transitively resolves 6.4.6 or later on its own (check with bun audit)."
  }
}
```

## Not governed here

- The broader `catalog` block (dozens of entries) is governed by `check:catalog` (`scripts/lint/no-duplicate-deps.ts`), which flags direct deps that should move to the catalog and catalog violations.
- `packages/api/container_src` is intentionally **not** a workspace (it ships as a standalone container with its own `bun.lock`), so root overrides and the catalog do not reach it. Its dependency strategy is tracked separately.
