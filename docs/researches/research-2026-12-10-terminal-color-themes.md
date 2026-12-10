---
title: "Terminal color themes"
created-date: 2026-12-10
status: completed
agent: codex
---

## Goal

Define how `word-counter` selects a terminal palette, shares styles across CLI commands, and lets users suppress color for an invocation.

## Settled Decisions

- Support two explicit themes, `dark` and `light`. With no theme override in config or on the CLI, select `dark` and use standard cyan for the version accent. Terminal background and color capability are independent of theme selection.
- Store the preference as `color.theme` in the existing config file. Use the existing user and current-working-directory config discovery. A project can override the user's default for that directory.
- Use `--color-theme=light|dark` for a one-off override. Theme precedence is CLI flag → current-working-directory config → user config → built-in `dark`.
- Register `--no-color` as a CLI option for counting, `inspect`, `doctor`, and `--version`. It and the existing `NO_COLOR` environment variable suppress ANSI text styling on both output streams, even when a theme is selected or color is forced.

To make `light` the default across projects, add this to the user-level `wc-intl-seg.config.toml`:

```toml
[color]
theme = "light"
```

## Current Structure

| Surface | Current behavior |
| --- | --- |
| [Root command](../../src/command.ts) and [version formatter](../../src/cli/program/version.ts) | The CLI formats `--version` before Commander parses arguments. The count action reads config later. Picocolors reads `--no-color` directly from process arguments and can suppress the version styling today. Normal counting rejects the flag as an unknown option. |
| [Count renderer](../../src/cli/output/render.ts) and [batch runtime](../../src/cli/runtime/batch.ts) | Cyan accents highlight section totals on stdout. Yellow is used for non-word counts on stdout and skipped paths or jobs warnings on stderr. |
| [Inspect command](../../src/cli/inspect/run.ts) | `inspect` has its own argument parser and loads config. It styles informational messages, warnings, and errors on stderr. |
| [Doctor command](../../src/cli/doctor/run.ts) and [renderer](../../src/cli/doctor/render.ts) | `doctor` has its own argument parser and currently bypasses config. Its text report uses red, yellow, and green for status, booleans, and ordinary numbers. JSON is serialized separately. |

The direct Picocolors imports use stdout's terminal status for the default color decision, including when a caller writes to stderr. Picocolors also scans the full process argument list for `--no-color`, including arguments after `--`. A shared policy can check the destination stream and use parsed CLI options.

## Implementation Direction

- Resolve theme and color suppression for each CLI invocation. Share a small set of styles such as accent, warning, error, success, and emphasis. Keep message wording, layout, and stream selection with the existing renderers.
- Include `color.enabled = false` as the persistent equivalent of `--no-color`. Resolve it through the existing per-key config merge. An effective `false` suppresses styling even with `FORCE_COLOR`, while an omitted or `true` value leaves color eligibility to the destination stream and CLI or environment controls. Explicit `--no-color` and `NO_COLOR` suppress styling regardless of the config value.
- Handle the color options across the root command and both subcommands, including the early `--version` path. Test argument order and ensure `word-counter -- --no-color` treats `--no-color` as input text. Pass the parsed flag's suppression decision into the shared formatter.
- Apply the selected palette only to human-readable text. Keep JSON and raw payloads free of ANSI styling. Use text such as `Warning:`, `ok`, and `fail` to convey meaning in plain output.
- Reserve status styles for diagnostics and check outcomes. Use the terminal's foreground for ordinary numbers and settings, including Doctor's `disabled by env` value and non-word counts.
- When the behavior ships, update the [config guide](../guides/config-usage-guide.md) and [schema](../schemas/default-config.md) with the user-level example, precedence, and accepted values. Add a concise usage example to the [README](../../README.md), align the [Doctor guide](../guides/doctor-usage-guide.md), and describe the options in the applicable release note.
- Refresh the [TOML](../../examples/wc-config/wc-intl-seg.config.toml), [JSONC](../../examples/wc-config/wc-intl-seg.config.jsonc), and [JSON](../../examples/wc-config/wc-intl-seg.config.json) files under `examples/wc-config/` together. Show `color.theme = "dark"` in each format and use the config guide for the `light` override and `color.enabled = false` opt-out examples.

### Theme Palettes and Fallback

| Role | Dark | Light | Minimum contrast across sampled light backgrounds |
| --- | --- | --- | --- |
| Accent | Standard cyan | Deep teal `#006B73` | 5.40:1 |
| Warning | ANSI yellow | Dark amber `#805400` | 5.68:1 |
| Error | ANSI red | Deep red `#A52626` | 6.23:1 |
| Success | ANSI green | Forest green `#24683D` | 5.80:1 |

The minima are calculated over `#FFFFFF`, `#F5F5F5`, `#FDF6E3`, and `#EEEEEE`. Each exceeds the 4.5:1 design target on these samples. Use the destination terminal's own background for both themes. [W3C contrast calculation](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html#dfn-contrast-ratio)

Use the specified light-theme colors when the destination stream supports true color. With limited or unknown color depth, use the terminal's default foreground for all light-theme roles and keep textual labels and emphasis. Check actual version, warning, and Doctor output on a true-color terminal and on a limited-color terminal during implementation.

### Invalid Config

Honor valid config on all four command paths. If config loading fails, `--version` and `doctor` use `dark` unless a valid `--color-theme` flag supplies a theme. `--no-color` and `NO_COLOR` still suppress styling. Counting and `inspect` use their existing config error handling.

| Command | Behavior when config loading fails |
| --- | --- |
| `--version` | Print the version to stdout and exit successfully. Keep stderr empty so the version check stays scriptable. |
| `doctor` | Print one plain warning to stderr identifying the config issue, then run diagnostics. Keep the report on stdout and derive the exit status from the diagnostic result, including in JSON mode. |

## Validation to Carry Into Implementation

Verify the built-in default, flag and config precedence, invalid theme values, and plain output with `--no-color`, `NO_COLOR`, and `color.enabled = false`, including with forced color. Exercise the built CLI across counting, `inspect`, `doctor`, and `--version`, and test stdout and stderr redirection independently. Check malformed config with and without explicit color flags and verify Doctor's JSON payload and exit status.

Validate each refreshed example independently with the CLI's config discovery and parser. Put one example at a time in a clean working directory with an isolated user config location so same-directory file priority cannot mask a format-specific error. Verify that each file loads and resolves the same color settings. In temporary copies of each format, also verify that `theme = "light"` selects the light theme and `enabled = false` suppresses styling.

## Related Plans

- [Terminal color theme implementation](../plans/plan-2026-12-10-terminal-color-themes.md)
