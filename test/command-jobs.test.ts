import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { validateStandalonePrintJobsLimitUsage } from "../src/cli/runtime/options";
import { createCliHarness } from "./support/cli-harness";

const { captureCli } = createCliHarness();

describe("CLI jobs diagnostics", () => {
  test("prints jobs limit summary as JSON", async () => {
    const output = await captureCli(["--print-jobs-limit"]);
    const parsed = JSON.parse(output.stdout[0] ?? "{}");

    expect(typeof parsed.suggestedMaxJobs).toBe("number");
    expect(typeof parsed.cpuLimit).toBe("number");
    expect(typeof parsed.uvThreadpool).toBe("number");
    expect(typeof parsed.ioLimit).toBe("number");
    expect(parsed.suggestedMaxJobs >= 1).toBeTrue();
  });

  test("enforces standalone usage for --print-jobs-limit", () => {
    expect(() =>
      validateStandalonePrintJobsLimitUsage([
        "node",
        "word-counter",
        "--print-jobs-limit",
        "--format",
        "json",
      ]),
    ).toThrow("`--print-jobs-limit` must be used alone.");
  });

  test("the source CLI prints thrown jobs-option errors without ANSI styling", () => {
    const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
    const result = Bun.spawnSync([process.execPath, bin, "--no-color", "--jobs", "bad"], {
      env: { ...process.env, FORCE_COLOR: "3", NO_COLOR: "" },
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe("");
    expect(result.stderr.toString()).toBe("Failed to run CLI: `--jobs` must be an integer >= 1.\n");
  });
});
