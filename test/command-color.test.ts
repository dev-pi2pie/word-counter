import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCliHarness } from "./support/cli-harness";

const { makeTempFixture } = createCliHarness();
const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
const ansi = "\x1b[";
const darkAccent = "\x1b[36m";
const lightAccent = "\x1b[38;2;0;107;115m";

async function fixture() {
  const cwd = await makeTempFixture("cli-color");
  const user = join(cwd, "user");
  await mkdir(user);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: user,
    USERPROFILE: user,
    XDG_CONFIG_HOME: user,
    APPDATA: user,
    FORCE_COLOR: "3",
  };
  delete env.NO_COLOR;
  const configName = "wc-intl-seg.config.json";
  return {
    run(args: string[], overrides: NodeJS.ProcessEnv = {}) {
      const result = spawnSync(process.execPath, [bin, ...args], {
        cwd,
        env: { ...env, ...overrides },
        encoding: "utf8",
      });
      if (result.error) throw result.error;
      return result;
    },
    writeUserConfig(contents: string) {
      return writeFile(join(user, configName), contents);
    },
    writeProjectConfig(contents: string) {
      return writeFile(join(cwd, configName), contents);
    },
  };
}

describe("CLI color settings", () => {
  test("version resolves default, user, project and CLI theme in order", async () => {
    const { run, writeUserConfig, writeProjectConfig } = await fixture();
    expect(run(["--version"]).stdout).toContain(darkAccent);
    await writeUserConfig('{"color":{"theme":"light"}}');
    expect(run(["--version"]).stdout).toContain(lightAccent);
    await writeProjectConfig('{"color":{"theme":"dark"}}');
    expect(run(["--version"]).stdout).toContain(darkAccent);
    expect(run(["--version", "--color-theme=light"]).stdout).toContain(lightAccent);
    expect(run(["--color-theme", "light", "-v"]).stdout).toContain(lightAccent);
  });

  test("suppression wins over forcing and project theme alone preserves user opt-out", async () => {
    const { run, writeUserConfig, writeProjectConfig } = await fixture();
    expect(run(["--no-color", "--version"]).stdout).not.toContain(ansi);
    expect(run(["--version", "--no-color"]).stdout).not.toContain(ansi);
    expect(run(["--version"], { NO_COLOR: "1" }).stdout).not.toContain(ansi);
    await writeUserConfig('{"color":{"enabled":false}}');
    await writeProjectConfig('{"color":{"theme":"light"}}');
    expect(run(["--version"]).stdout).not.toContain(ansi);
    await writeProjectConfig('{"color":{"enabled":true,"theme":"light"}}');
    expect(run(["--version"]).stdout).toContain(lightAccent);
  });

  test("accepts options before and after subcommands and preserves literal arguments", async () => {
    const { run } = await fixture();
    for (const args of [
      ["--no-color", "inspect", "hello"],
      ["inspect", "--color-theme=light", "--no-color", "hello"],
      ["--color-theme", "light", "doctor", "--no-color", "--format=json"],
      ["--no-color", "hello"],
    ]) {
      expect(run(args).status).toBe(0);
    }
    const literal = run(["inspect", "--", "--no-color"]);
    expect(literal.status).toBe(0);
    expect(literal.stdout).toContain("--no-color");
    for (const args of [["--version"], ["inspect", "hello"], ["doctor"]]) {
      const invalid = run([...args, "--color-theme=auto"]);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("--color-theme");
    }
  });

  test("malformed config keeps version and Doctor available while count and inspect fail", async () => {
    const { run, writeProjectConfig } = await fixture();
    const doctorArgs = ["doctor", "--format=json"];
    const baseline = run(doctorArgs);
    await writeProjectConfig('{"color":{"theme":"auto"}}');

    const version = run(["--version"]);
    expect(version.status).toBe(0);
    expect(version.stdout).toContain(darkAccent);
    expect(version.stderr).toBe("");
    expect(run(["--version", "--color-theme=light"]).stdout).toContain(lightAccent);

    const doctor = run(doctorArgs);
    expect(doctor.status).toBe(baseline.status);
    expect(JSON.parse(doctor.stdout)).toEqual(JSON.parse(baseline.stdout));
    expect(doctor.stderr.split("\n").filter(Boolean)).toHaveLength(1);
    expect(doctor.stderr).toContain("color.theme");
    expect(doctor.stderr).not.toContain(ansi);

    for (const args of [["hello"], ["inspect", "hello"]]) {
      const invalid = run(args);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("color.theme");
    }
  });
});
