---
title: "Refresh Node.js and Cargo dependencies"
created-date: 2026-12-10
status: completed
agent: codex
---

## Node.js

Refreshed development dependencies in [package.json](../../../package.json) and [bun.lock](../../../bun.lock).

| Dependency | Previous | Resolved |
| --- | --- | --- |
| `@types/node` | `26.6.6` | `26.6.11` |
| `oxlint` | `1.95.0` | `1.97.0` |
| `oxfmt` | `0.78.0` | `0.82.0` |
| `tsdown` | `0.23.7` | `0.23.9` |

Gave shared declaration chunks a `-shared` suffix in [tsdown.config.ts](../../../tsdown.config.ts). Both root `types` fields now point to the public entry at `dist/esm/index.d.mts`.

With Bun 1.4.5 and Node.js 22.24.0, frozen install, source and test type checks, lint, and formatting passed. `bun audit` found no vulnerabilities across 115 packages.

## Cargo

Replaced four yanked crates in [Cargo.lock](../../../crates/language-detector/Cargo.lock).

| Crate | Previous | Resolved |
| --- | --- | --- |
| `serde`, `serde_core`, `serde_derive` | `1.0.229` | `1.0.230` |
| `pin-project-lite` | `0.2.18` | `0.2.19` |

With Rust 1.100.0, the locked WASM target check and `cargo test --locked` passed. `cargo audit --deny yanked` reported no advisories or yanked versions.

## Package validation

The full WASM-inclusive build, package-content verification, and all 408 Bun tests passed. An installed tarball compiled root and detector imports with TypeScript 5.9.3, 6.0.3, and 7.0.2. Its CLI reported `0.2.1-canary.1` and counted two words in `Hello world`.
