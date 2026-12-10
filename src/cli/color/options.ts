import { COLOR_THEME_VALUES } from "../config/schema";
import type { ColorTheme, WordCounterConfig } from "../config/types";

export type ColorOptions = { theme?: ColorTheme; noColor?: boolean };
export type ColorSettings = { theme: ColorTheme; enabled: boolean };

type ParsedColorOption = { consumed: number; options: ColorOptions } | { error: string };

export function readColorOption(tokens: string[], index: number): ParsedColorOption | undefined {
  const token = tokens[index];
  if (token === "--no-color") {
    return { consumed: 1, options: { noColor: true } };
  }
  const separateValue = token === "--color-theme";
  if (!separateValue && !token?.startsWith("--color-theme=")) {
    return undefined;
  }
  const value = separateValue ? tokens[index + 1] : token.slice("--color-theme=".length);
  const theme = COLOR_THEME_VALUES.find((candidate) => candidate === value);
  return theme
    ? { consumed: separateValue ? 2 : 1, options: { theme } }
    : { error: "`--color-theme` must be `dark` or `light`." };
}

export function moveLeadingColorOptionsAfterSubcommand(argv: string[]): string[] {
  let index = 2;
  for (
    let option = readColorOption(argv, index);
    option && "consumed" in option;
    option = readColorOption(argv, index)
  ) {
    index += option.consumed;
  }
  const command = argv[index];
  if (index === 2 || (command !== "inspect" && command !== "doctor")) {
    return argv;
  }
  return [...argv.slice(0, 2), command, ...argv.slice(2, index), ...argv.slice(index + 1)];
}

export function resolveColorSettings(
  config: WordCounterConfig["color"],
  options: ColorOptions,
  env: NodeJS.ProcessEnv,
): ColorSettings {
  return {
    theme: options.theme ?? config?.theme ?? "dark",
    enabled: !options.noColor && !env.NO_COLOR && config?.enabled !== false,
  };
}
