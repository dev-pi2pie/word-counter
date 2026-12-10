import { Console } from "node:console";

const diagnostics = new Console({
  stdout: process.stdout,
  stderr: process.stderr,
  colorMode: false,
  ignoreErrors: true,
});

// Keep caller-supplied styling and treat terminal diagnostics as best-effort.
export function writeStderrLine(line: string): void {
  diagnostics.error(line);
}
