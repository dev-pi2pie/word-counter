import { applyConfigToInspectInvocation, resolveWordCounterConfig } from "../config";
import { resolveColorSettings } from "../color/options";
import { createCliStyles, type CliStyles } from "../color/styles";
import { resolveDisplayConfig } from "../config/resolve";
import { runInspectBatch } from "./batch";
import { printInspectHelp } from "./help";
import { loadInspectBatchInputs, loadSingleInspectInput, selectInspectText } from "./input";
import { validateInspectInvocation } from "./parse";
import { runSingleInspect } from "./single";
import type { ExecuteInspectCommandOptions } from "./types";

export function isExplicitInspectInvocation(argv: string[]): boolean {
  return argv[2] === "inspect";
}

function emitConfigNotes(notes: string[], styles: CliStyles): void {
  for (const note of notes) {
    const warningLine = note.startsWith("Warning:") ? note : `Warning: ${note}`;
    process.stderr.write(`${styles.warning(warningLine)}\n`);
  }
}

function shouldEmitEngineContentGateInfo(validated: {
  view: "engine" | "pipeline";
  detector: "wasm" | "regex";
  contentGateMode: "default" | "strict" | "loose" | "off";
  sources: {
    contentGate: boolean;
  };
}): boolean {
  if (validated.view !== "engine" || validated.detector !== "wasm") {
    return false;
  }

  return validated.sources.contentGate || validated.contentGateMode !== "default";
}

function emitEngineContentGateInfo(styles: CliStyles): void {
  const message =
    "Info: `--content-gate` does not affect `inspect --view engine`; engine view shows raw detector output. Use `--view pipeline` to inspect eligibility and content-gate restrictions.";
  process.stderr.write(`${styles.accent(message)}\n`);
}

export async function executeInspectCommand({
  argv,
  runtime,
}: ExecuteInspectCommandOptions): Promise<void> {
  const parsed = validateInspectInvocation(argv);
  const env = runtime?.env ?? process.env;
  if (!parsed.ok) {
    const { color } = await resolveDisplayConfig({ env: runtime?.env, cwd: runtime?.cwd });
    const styles = createCliStyles(
      resolveColorSettings(color, parsed.color, env),
      process.stderr,
      env,
    );
    process.stderr.write(`${styles.error(`error: ${parsed.message}`)}\n`);
    process.exitCode = 1;
    return;
  }

  if (parsed.help) {
    printInspectHelp();
    process.exitCode = 0;
    return;
  }

  let styles = createCliStyles(
    resolveColorSettings(undefined, parsed.color, env),
    process.stderr,
    env,
  );
  let validated = parsed;

  try {
    const resolvedConfig = await resolveWordCounterConfig({
      env: runtime?.env,
      cwd: runtime?.cwd,
    });
    styles = createCliStyles(
      resolveColorSettings(resolvedConfig.config.color, parsed.color, env),
      process.stderr,
      env,
    );
    validated = applyConfigToInspectInvocation(validated, resolvedConfig.config);
    emitConfigNotes(resolvedConfig.notes, styles);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${styles.error(`error: ${message}`)}\n`);
    process.exitCode = 1;
    return;
  }

  if (validated.view === "engine" && validated.detector === "regex") {
    process.stderr.write(`${styles.error("error: `--view engine` requires `--detector wasm`.")}\n`);
    process.exitCode = 1;
    return;
  }

  if (shouldEmitEngineContentGateInfo(validated)) {
    emitEngineContentGateInfo(styles);
  }

  try {
    if (validated.paths.length === 0) {
      const input = await loadSingleInspectInput(
        undefined,
        validated.textTokens,
        validated.section,
      );
      await runSingleInspect(validated, input);
      return;
    }

    const loaded = await loadInspectBatchInputs(validated.paths, {
      pathMode: validated.pathMode,
      pathDetectBinary: validated.pathDetectBinary,
      recursive: validated.recursive,
      includeExt: validated.includeExt,
      excludeExt: validated.excludeExt,
      ...(validated.regex !== undefined ? { regex: validated.regex } : {}),
    });

    const directSinglePath =
      validated.paths.length === 1 &&
      loaded.files.length === 1 &&
      loaded.skipped.length === 0 &&
      loaded.failures.length === 0 &&
      loaded.files[0]?.source === "direct";

    if (directSinglePath) {
      const file = loaded.files[0];
      if (!file) {
        throw new Error("Missing inspect file input.");
      }
      await runSingleInspect(validated, {
        text: selectInspectText(file.text, validated.section),
        sourceType: "path",
        path: file.path,
      });
      return;
    }

    await runInspectBatch(validated, loaded);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${styles.error(`error: ${message}`)}\n`);
    process.exitCode = 1;
  }
}
