import pc from "picocolors";
import type { ColorSettings } from "./options";

type ColorStream = {
  isTTY?: boolean;
  getColorDepth?(env: NodeJS.ProcessEnv): number;
};

const lightPalette = {
  accent: [0, 107, 115],
  warning: [128, 84, 0],
  error: [165, 38, 38],
  success: [36, 104, 61],
} as const;

const plain = (value: string): string => value;

export function createCliStyles(
  settings: ColorSettings,
  stream: ColorStream,
  env: NodeJS.ProcessEnv,
) {
  const force = Boolean(env.FORCE_COLOR && env.FORCE_COLOR !== "0");
  const enabled = settings.enabled && (force || (stream.isTTY && env.TERM !== "dumb"));
  const colors = pc.createColors(Boolean(enabled));
  // Node checks for the key even when its value is empty.
  const depthEnv = env.NO_COLOR === "" ? { ...env } : env;
  if (depthEnv !== env) delete depthEnv.NO_COLOR;
  const trueColor =
    enabled && (stream.getColorDepth?.(depthEnv) ?? (env.FORCE_COLOR === "3" ? 24 : 1)) >= 24;

  const light = (role: keyof typeof lightPalette) =>
    trueColor
      ? (value: string): string => `\x1b[38;2;${lightPalette[role].join(";")}m${value}\x1b[39m`
      : plain;

  return {
    accent: settings.theme === "dark" ? colors.cyan : light("accent"),
    warning: settings.theme === "dark" ? colors.yellow : light("warning"),
    error: settings.theme === "dark" ? colors.red : light("error"),
    success: settings.theme === "dark" ? colors.green : light("success"),
    emphasis: colors.bold,
    italic: colors.italic,
  };
}

export type CliStyles = ReturnType<typeof createCliStyles>;
