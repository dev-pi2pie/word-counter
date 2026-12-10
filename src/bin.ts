import { runCli } from "./command";

runCli().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Failed to run CLI: ${message}\n`);
  process.exitCode = 1;
});
