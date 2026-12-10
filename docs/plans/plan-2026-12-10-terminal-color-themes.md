---
title: "Terminal color theme implementation"
created-date: 2026-12-10
status: active
agent: codex
---

## Goal

Give `word-counter` one shared terminal color policy for counting, `inspect`, `doctor`, and `--version`. Users can save a theme in config, override it for one invocation, or turn styling off.

## Related Research

- [Terminal color themes](../researches/research-2026-12-10-terminal-color-themes.md)

## Behavior to Deliver

- Support `dark` and `light`. Use `dark` with standard cyan by default. Select the theme in this order: `--color-theme`, working-directory config, user config, built-in default. Theme selection depends on explicit settings. The destination stream determines available color depth.
- Add `color.theme` and `color.enabled` to the existing config schema and merge. `--no-color`, `NO_COLOR`, or an effective `color.enabled = false` suppresses styling on stdout and stderr, including with `FORCE_COLOR`. An omitted or `true` value permits normal color eligibility checks.
- Use the research palette for `light` on true-color streams and the terminal foreground on streams with limited or unknown color depth. Share semantic styles while keeping output text, destinations, and exit status with the command renderers. Keep machine-readable output free of styling.
- Honor valid config on all four paths. On config errors, use the built-in theme for `--version` and `doctor` unless a valid CLI theme overrides it. `--version` prints its usual result quietly. `doctor` reports one plain warning on stderr and continues with its usual stdout report and diagnostic exit status. Counting and `inspect` retain existing config error behavior.

## Phase 1 — Establish Config and CLI Behavior

- [ ] Record the current color call sites, argument routes, config loading points, and stdout/stderr behavior in the job record before editing the implementation.
- [ ] Add the config keys and flags. Verify theme precedence, explicit suppression, invalid option values, flags around the early version path and subcommands, and literal input after `--`.
- [ ] Verify valid and malformed config on counting, `inspect`, `doctor`, and `--version`, including the Doctor warning, JSON result, and diagnostic exit status.

## Phase 2 — Apply Shared Styles and Verify Output

- [ ] Use shared styles for the version label, count output, batch diagnostics, `inspect`, and `doctor`. Keep ordinary values in the terminal foreground and use status colors for check outcomes and diagnostics.
- [ ] Verify the built CLI on true-color and limited-color terminals. Check both themes, plain output under each suppression control with `FORCE_COLOR`, and stdout and stderr redirection independently. Verify that raw and JSON payloads remain free of ANSI styling.
- [ ] Run the existing type checks, lint, formatting, build, package-content verification, and Bun test suite. Record the commands and results in the job record.

## Phase 3 — Refresh Examples and Documentation

- [ ] Add the same `color.theme = "dark"` setting to the [TOML](../../examples/wc-config/wc-intl-seg.config.toml), [JSONC](../../examples/wc-config/wc-intl-seg.config.jsonc), and [JSON](../../examples/wc-config/wc-intl-seg.config.json) examples.
- [ ] Validate each example separately through actual CLI config discovery and parsing. Use a fresh working directory and isolated user config location for each run, with one format present per scope so file priority cannot hide a broken example. Assert that the file was loaded and its effective theme is `dark`. Test temporary variants that select `light` and set `enabled = false`, and verify that suppression holds with `FORCE_COLOR`.
- [ ] Update the [config guide](../guides/config-usage-guide.md), [schema](../schemas/default-config.md), [README](../../README.md), [Doctor guide](../guides/doctor-usage-guide.md), and the applicable release note. Review the docs against the implemented flags, merge rules, and verified examples.

## Unified Implementation Job Record

When implementation starts, set this plan to `active` and create one `in-progress` job record at `docs/plans/jobs/YYYY-MM-DD-terminal-color-themes.md` using the implementation start date in UTC. Link the job from this plan and link back to this plan from the job. Use that record for all phases.

[Terminal color themes job record](jobs/2026-12-10-terminal-color-themes.md)

- Capture the starting commit and current CLI behavior, then record actual file-level edits, design decisions, and any changes in scope.
- Write Git SHAs in short form. Use `git rev-parse --short` for individual commits and abbreviate both endpoints of reviewed ranges, for example `9a414c8..a1b2c3d`.
- Record validation by phase. For TOML, JSONC, and JSON, give each format its own result with the selected file, command or test, effective settings, and any failures and fixes.
- Record the reviewed diff or commit range, findings, and the result of re-review after corrections. Update the plan checkboxes as their evidence and reviews land. Mark the job and plan `completed` when the final evidence, documentation, and review agree.
