import { Command, Option } from "commander";
import { moveLeadingColorOptionsAfterSubcommand, resolveColorSettings } from "./cli/color/options";
import { createCliStyles, type CliStyles } from "./cli/color/styles";
import { resolveDisplayConfig } from "./cli/config/resolve";
import { COLOR_THEME_VALUES } from "./cli/config/schema";
import type { ColorTheme } from "./cli/config/types";
import {
  applyConfigToCountOptions,
  deriveCountCliSources,
  deriveInitialCountProgressMode,
  resolveWordCounterConfig,
} from "./cli/config";
import { createDebugChannel } from "./cli/debug/channel";
import { executeDoctorCommand, isExplicitDoctorInvocation } from "./cli/doctor/run";
import { executeInspectCommand, isExplicitInspectInvocation } from "./cli/inspect/run";
import { writeStderrLine } from "./cli/output/stderr";
import { configureProgramOptions } from "./cli/program/options";
import { getFormattedVersionLabel } from "./cli/program/version";
import { resolveBatchJobsLimit } from "./cli/batch/jobs/limits";
import { executeBatchCount } from "./cli/runtime/batch";
import { WASM_DETECTOR_RUNTIME_UNAVAILABLE_MESSAGE } from "./detector";
import {
  hasPathInput,
  resolveCountRunOptions,
  resolveDebugReportPathOption,
  validateStandalonePrintJobsLimitUsage,
  validateSingleRegexOptionUsage,
} from "./cli/runtime/options";
import { executeSingleCount } from "./cli/runtime/single";
import type { CliActionOptions, RunCliOptions } from "./cli/runtime/types";
import type { WordCounterMode } from "./wc";
import { normalizeMode } from "./wc/mode";

function emitConfigNotes(notes: string[], styles: CliStyles): void {
  for (const note of notes) {
    const warningLine = note.startsWith("Warning:") ? note : `Warning: ${note}`;
    writeStderrLine(styles.warning(warningLine));
  }
}

export async function runCli(
  argv: string[] = process.argv,
  runtime: RunCliOptions = {},
): Promise<void> {
  const commandArgv = moveLeadingColorOptionsAfterSubcommand(argv);
  const env = runtime.env ?? process.env;
  if (isExplicitDoctorInvocation(commandArgv)) {
    await executeDoctorCommand({
      argv: commandArgv,
      runtime: runtime.doctor,
      config: { env, cwd: runtime.cwd },
    });
    return;
  }

  if (isExplicitInspectInvocation(commandArgv)) {
    await executeInspectCommand({ argv: commandArgv, runtime });
    return;
  }

  const program = new Command();
  const parseMode = (value: string): WordCounterMode => {
    const normalized = normalizeMode(value);
    if (!normalized) {
      throw new Error(`Invalid mode: ${value}`);
    }
    return normalized;
  };

  program
    .name("word-counter")
    .description("Locale-aware word counting powered by Intl.Segmenter.")
    .option("-v, --version", "output the version number")
    .addOption(
      new Option("--color-theme <theme>", "terminal color theme").choices(COLOR_THEME_VALUES),
    )
    .option("--no-color", "disable terminal text styling")
    .addHelpText(
      "after",
      "\nCommands:\n  inspect [options] [text...]  inspect detector behavior without count output\n  doctor [options]             report runtime diagnostics for this host",
    );

  configureProgramOptions(program, parseMode);

  program.action(
    async (
      textTokens: string[],
      rawOptions: CliActionOptions & {
        progress: boolean;
        color: boolean;
        colorTheme?: ColorTheme;
        version?: boolean;
      },
    ) => {
      const colorOptions = { theme: rawOptions.colorTheme, noColor: rawOptions.color === false };
      if (rawOptions.version) {
        const { color } = await resolveDisplayConfig({ env, cwd: runtime.cwd });
        const settings = resolveColorSettings(color, colorOptions, env);
        console.log(getFormattedVersionLabel(createCliStyles(settings, process.stdout, env)));
        return;
      }
      let colorSettings = resolveColorSettings(undefined, colorOptions, env);
      let styles = createCliStyles(colorSettings, process.stderr, env);
      if (rawOptions.printJobsLimit) {
        try {
          validateStandalonePrintJobsLimitUsage(argv);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          program.error(styles.error(message));
          return;
        }

        console.log(JSON.stringify(resolveBatchJobsLimit()));
        return;
      }

      let options: CliActionOptions = {
        ...rawOptions,
        pathDetectBinary: rawOptions.pathDetectBinary ?? true,
        progressMode: deriveInitialCountProgressMode(program, rawOptions.progress),
      };

      try {
        const resolvedConfig = await resolveWordCounterConfig({
          env: runtime.env,
          cwd: runtime.cwd,
        });
        colorSettings = resolveColorSettings(resolvedConfig.config.color, colorOptions, env);
        styles = createCliStyles(colorSettings, process.stderr, env);
        options = applyConfigToCountOptions(
          options,
          resolvedConfig.config,
          deriveCountCliSources(program),
        );
        if (!options.quietWarnings) {
          emitConfigNotes(resolvedConfig.notes, styles);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(styles.error(message));
        return;
      }

      const debugEnabled = Boolean(options.debug);
      const debugReportPath = resolveDebugReportPathOption(options.debugReport);
      const debugReportEnabled = options.debugReport !== undefined && options.debugReport !== false;

      if (options.verbose && !debugEnabled) {
        program.error(styles.error("`--verbose` requires `--debug`."));
        return;
      }

      if (options.detectorEvidence && !debugEnabled) {
        program.error(styles.error("`--detector-evidence` requires `--debug`."));
        return;
      }

      if (options.detectorEvidence && options.detector !== "wasm") {
        program.error(styles.error("`--detector-evidence` requires `--detector wasm`."));
        return;
      }

      if (debugReportEnabled && !debugEnabled) {
        program.error(styles.error("`--debug-report` requires `--debug`."));
        return;
      }

      const teeEnabled = Boolean(options.debugReportTee || options.debugTee);

      if (teeEnabled && !debugReportEnabled) {
        program.error(
          styles.error("`--debug-report-tee` (alias: `--debug-tee`) requires `--debug-report`."),
        );
        return;
      }

      try {
        validateSingleRegexOptionUsage(argv);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(styles.error(message));
        return;
      }

      let debug;
      try {
        debug = createDebugChannel({
          enabled: debugEnabled,
          verbosity: options.verbose ? "verbose" : "compact",
          report: debugReportEnabled
            ? {
                path: debugReportPath,
                tee: teeEnabled,
                autogeneratedNamePrefix: options.detectorEvidence
                  ? "wc-detector-evidence"
                  : "wc-debug",
              }
            : undefined,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        program.error(styles.error(`Failed to initialize debug diagnostics: ${message}`));
        return;
      }

      try {
        const resolved = resolveCountRunOptions(options);
        const stdoutStyles = createCliStyles(colorSettings, process.stdout, env);
        if (hasPathInput(options.path)) {
          await executeBatchCount({
            argv,
            options,
            runtime,
            resolved,
            debug,
            teeEnabled,
            stdoutStyles,
            stderrStyles: styles,
          });
          return;
        }

        await executeSingleCount({
          textTokens,
          options,
          resolved,
          debug,
          styles: stdoutStyles,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message === "No input provided. Pass text, pipe stdin, or use --path.") {
          program.error(styles.error(message));
          return;
        }
        if (message === "No readable text-like inputs were found from --path.") {
          program.error(styles.error(message));
          return;
        }
        if (message === WASM_DETECTOR_RUNTIME_UNAVAILABLE_MESSAGE) {
          writeStderrLine(styles.error(message));
          process.exitCode = 1;
          return;
        }
        program.error(message);
      } finally {
        await debug.close();
      }
    },
  );

  await program.parseAsync(argv);
  if (process.exitCode === undefined) {
    process.exitCode = 0;
  }
}

export { buildBatchSummary } from "./cli/batch/aggregate";
export { loadBatchInputs } from "./cli/path/load";
export { resolveBatchFilePaths } from "./cli/path/resolve";
