import { runCli } from "./command";
import { writeStderrLine } from "./cli/output/stderr";

runCli().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  writeStderrLine(`Failed to run CLI: ${message}`);
  process.exitCode = 1;
});
