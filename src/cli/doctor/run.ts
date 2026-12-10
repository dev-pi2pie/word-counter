import { readColorOption, resolveColorSettings, type ColorOptions } from "../color/options";
import { createCliStyles } from "../color/styles";
import { resolveDisplayConfig } from "../config/resolve";
import type { DiscoverConfigOptions } from "../config/types";
import { writeStderrLine } from "../output/stderr";
import { createDoctorReport } from "./checks";
import { renderDoctorReport } from "./render";
import type { DoctorOutputFormat, DoctorRuntimeOverrides } from "./types";

type ExecuteDoctorCommandOptions = {
  argv: string[];
  runtime?: DoctorRuntimeOverrides;
  config?: DiscoverConfigOptions;
};

type ValidDoctorInvocation =
  | {
      ok: true;
      format: DoctorOutputFormat;
      pretty: boolean;
      color: ColorOptions;
    }
  | {
      ok: true;
      help: true;
    }
  | {
      ok: false;
      message: string;
      color: ColorOptions;
    };

const DOCTOR_HELP_LINES = [
  "Usage: word-counter doctor [options]",
  "",
  "report runtime diagnostics for this host",
  "",
  "Options:",
  "  --format <format>  doctor output format (json)",
  "  --pretty           pretty print doctor JSON output (default: false)",
  "  --color-theme <theme>  terminal color theme (dark or light)",
  "  --no-color            disable terminal text styling",
  "  -h, --help         display help for command",
];

function parseDoctorFormat(rawValue: string | undefined): DoctorOutputFormat | null {
  if (rawValue === undefined) {
    return "standard";
  }
  if (rawValue === "json") {
    return "json";
  }
  return null;
}

function validateDoctorInvocation(argv: string[]): ValidDoctorInvocation {
  const doctorIndex = argv.findIndex((token, index) => index >= 2 && token === "doctor");
  const tokens = doctorIndex >= 0 ? argv.slice(doctorIndex + 1) : [];
  let expectsFormatValue = false;
  let format: DoctorOutputFormat = "standard";
  let pretty = false;
  const color: ColorOptions = {};
  let firstError: string | undefined;
  const invalid = (message: string) => ({ ok: false as const, message, color });
  const unsupportedFormat = "`doctor` only supports default text output or `--format json`.";
  const missingFormat = "`--format` requires a value.";

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (!firstError && (token === "-h" || token === "--help")) {
      return { ok: true, help: true };
    }

    const colorOption = readColorOption(tokens, index);
    if (expectsFormatValue) {
      expectsFormatValue = false;
      if (token !== "--" && !colorOption) {
        const parsedFormat = parseDoctorFormat(token);
        if (parsedFormat === null) {
          firstError ??= unsupportedFormat;
        } else {
          format = parsedFormat;
        }
        continue;
      }
      firstError ??= missingFormat;
    }

    if (token === "--") {
      return invalid(firstError ?? "`doctor` does not accept positional inputs.");
    }

    if (colorOption) {
      if ("error" in colorOption) {
        firstError ??= colorOption.error;
        continue;
      }
      Object.assign(color, colorOption.options);
      index += colorOption.consumed - 1;
      continue;
    }

    if (token === "--format") {
      expectsFormatValue = true;
      continue;
    }

    if (token.startsWith("--format=")) {
      const rawValue = token.slice("--format=".length);
      if (rawValue.length === 0) {
        firstError ??= missingFormat;
        continue;
      }
      const parsedFormat = parseDoctorFormat(rawValue);
      if (parsedFormat === null) {
        firstError ??= unsupportedFormat;
        continue;
      }
      format = parsedFormat;
      continue;
    }

    if (token === "--pretty") {
      pretty = true;
      continue;
    }

    firstError ??= token.startsWith("-")
      ? `\`${token}\` is not supported by \`doctor\`.`
      : "`doctor` does not accept positional inputs.";
  }

  if (firstError) {
    return invalid(firstError);
  }

  if (expectsFormatValue) {
    return invalid(missingFormat);
  }

  if (pretty && format !== "json") {
    return invalid("`--pretty` requires `--format json`.");
  }

  return {
    ok: true,
    format,
    pretty,
    color,
  };
}

export function isExplicitDoctorInvocation(argv: string[]): boolean {
  if (argv[2] !== "doctor") {
    return false;
  }

  let hasPositionalInput = false;
  for (let index = 3; index < argv.length; index++) {
    const color = readColorOption(argv, index);
    if (color && "consumed" in color) {
      index += color.consumed - 1;
      continue;
    }
    if (argv[index]?.startsWith("-")) {
      return true;
    }
    hasPositionalInput = true;
  }
  return !hasPositionalInput;
}

function printDoctorHelp(): void {
  for (const line of DOCTOR_HELP_LINES) {
    console.log(line);
  }
}

export async function executeDoctorCommand({
  argv,
  runtime,
  config = {},
}: ExecuteDoctorCommandOptions): Promise<void> {
  const validated = validateDoctorInvocation(argv);
  if (!validated.ok) {
    const { color } = await resolveDisplayConfig(config);
    const env = config.env ?? process.env;
    const styles = createCliStyles(
      resolveColorSettings(color, validated.color, env),
      process.stderr,
      env,
    );
    writeStderrLine(styles.error(`error: ${validated.message}`));
    process.exitCode = 1;
    return;
  }

  if ("help" in validated) {
    printDoctorHelp();
    process.exitCode = 0;
    return;
  }

  const { color, warning } = await resolveDisplayConfig(config);
  if (warning) {
    writeStderrLine(`Warning: ${warning}`);
  }
  const env = config.env ?? process.env;
  const settings = resolveColorSettings(color, validated.color, env);
  const report = await createDoctorReport(runtime);
  renderDoctorReport(report, {
    format: validated.format,
    pretty: validated.pretty,
    styles: createCliStyles(settings, process.stdout, env),
  });
  process.exitCode = report.status === "fail" ? 2 : 0;
}
