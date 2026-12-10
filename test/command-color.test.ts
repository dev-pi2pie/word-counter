import { describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createCliHarness } from "./support/cli-harness";
import { resolveColorSettings } from "../src/cli/color/options";
import { createCliStyles } from "../src/cli/color/styles";
import { resolveWordCounterConfig } from "../src/cli/config/resolve";
import { validateInspectInvocation } from "../src/cli/inspect/parse";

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
    cwd,
    env,
    loadConfig: () => resolveWordCounterConfig({ cwd, env }),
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
    writeProjectConfig(contents: string, format = "json") {
      return writeFile(join(cwd, `wc-intl-seg.config.${format}`), contents);
    },
  };
}

describe("CLI color settings", () => {
  test("only a nonempty NO_COLOR disables light terminal colors", () => {
    const stream = {
      isTTY: true,
      // Node limits color depth when NO_COLOR is present, even if it is empty.
      getColorDepth: (env: NodeJS.ProcessEnv) =>
        "NO_COLOR" in env || env.COLORTERM !== "truecolor" ? 1 : 24,
    };

    for (const noColor of [undefined, "", "1"]) {
      const env: NodeJS.ProcessEnv = { TERM: "xterm-256color", COLORTERM: "truecolor" };
      if (noColor !== undefined) env.NO_COLOR = noColor;
      const settings = resolveColorSettings(undefined, { theme: "light" }, env);
      const styles = createCliStyles(settings, stream, env);
      expect(styles.accent("version")).toBe(noColor ? "version" : `${lightAccent}version\x1b[39m`);
      expect(env.NO_COLOR).toBe(noColor);
    }
  });

  test("version resolves default, user, project and CLI theme in order", async () => {
    const { run, writeUserConfig, writeProjectConfig } = await fixture();
    expect(run(["--version"]).stdout).toContain(darkAccent);
    await writeUserConfig('{"color":{"theme":"light"}}');
    expect(run(["--version"]).stdout).toContain(lightAccent);
    await writeProjectConfig('{"color":{"theme":"dark"}}');
    expect(run(["--version"]).stdout).toContain(darkAccent);
    expect(run(["--version", "--color-theme=light"]).stdout).toContain(lightAccent);
    expect(run(["--color-theme", "light", "-v"]).stdout).toContain(lightAccent);
    expect(run(["--version", "--", "--no-color"]).stdout).toContain(darkAccent);
    const literal = run(["--format", "json", "--", "--version"]);
    expect(literal.status).toBe(0);
    expect(JSON.parse(literal.stdout).total).toBe(1);
    for (const args of [
      ["--version", "--color-theme"],
      ["--version", "--unknown"],
    ]) {
      const invalid = run(args);
      expect(invalid.status).toBe(1);
      expect(invalid.stdout).toBe("");
    }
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

  test("keeps Bun debug stderr plain with --no-color and forced color", async () => {
    const { run } = await fixture();
    const output = run(["--no-color", "--debug", "hello world"]);
    expect(output.status).toBe(0);
    expect(output.stderr).toContain("[debug] ");
    expect(output.stderr).not.toContain(ansi);
  });

  test("keeps a successful Node count when the debug reader closes early", async () => {
    const { cwd, env } = await fixture();
    const build = await Bun.build({
      entrypoints: [bin],
      outdir: cwd,
      naming: "[name].mjs",
      target: "node",
    });
    expect(build.success).toBe(true);

    const child = spawn("node", [join(cwd, "bin.mjs"), "--no-color", "--debug", "--format=raw"], {
      cwd,
      env: { ...env, NODE_OPTIONS: undefined, NODE_NO_WARNINGS: "1" },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 4000,
    });
    let stdout = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    const lines = createInterface({ input: child.stderr });

    try {
      const [[status, signal], firstLine] = await Promise.all([
        once(child, "close"),
        (async () => {
          const first = await lines[Symbol.asyncIterator]().next();
          const stderrClosed = once(child.stderr, "close");
          child.stderr.destroy();
          await stderrClosed;
          child.stdin.end("hello world");
          return first.value;
        })(),
      ]);
      expect(firstLine).toStartWith("[debug] ");
      expect(firstLine).not.toContain(ansi);
      expect(stdout).toBe("2\n");
      expect(signal).toBeNull();
      expect(status).toBe(0);
    } finally {
      lines.close();
      child.kill();
    }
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
    expect(run(["--no-color", "doctor", "hello"]).stdout).toContain("Total words: 2");
    expect(run(["doctor", "--no-color", "hello"]).stdout).toContain("Total words: 2");
    for (const args of [["--version"], ["inspect", "hello"], ["doctor"]]) {
      const invalid = run([...args, "--color-theme=auto"]);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("--color-theme");
    }
  });

  test("Doctor and inspect render settings on the correct output stream", async () => {
    const { run, writeUserConfig, writeProjectConfig } = await fixture();
    await writeUserConfig('{"color":{"theme":"light"}}');
    await writeProjectConfig("{}");
    await writeProjectConfig("{}", "jsonc");
    expect(run(["doctor"]).stdout).toContain("\x1b[38;2;");
    expect(run(["inspect", "hello"]).stderr).toContain("\x1b[38;2;128;84;0m");

    await writeProjectConfig('{"color":{"theme":"dark"}}', "jsonc");
    expect(run(["doctor"]).stdout).not.toContain("\x1b[38;2;");
    expect(run(["inspect", "hello"]).stderr).toContain("\x1b[33m");
    expect(run(["doctor", "--color-theme=light"]).stdout).toContain("\x1b[38;2;");
    expect(run(["--color-theme=light", "inspect", "hello"]).stderr).toContain(
      "\x1b[38;2;128;84;0m",
    );
    expect(run(["doctor", "--no-color"]).stdout).not.toContain(ansi);
    expect(run(["inspect", "--no-color", "hello"]).stderr).not.toContain(ansi);
    expect(run(["doctor"], { NO_COLOR: "1" }).stdout).not.toContain(ansi);
    expect(run(["inspect", "hello"], { NO_COLOR: "1" }).stderr).not.toContain(ansi);
  });

  test("subcommand validation errors use stderr color settings", async () => {
    const { run, writeProjectConfig } = await fixture();
    const lightError = "\x1b[38;2;165;38;38m";

    for (const command of ["inspect", "doctor"]) {
      const args = [command, "--format", "raw"];
      const colored = run([...args, "--color-theme=light"]);
      expect(colored.status).toBe(1);
      expect(colored.stdout).toBe("");
      expect(colored.stderr).toStartWith(`${lightError}error: `);
      const plain = run([...args, "--no-color"]).stderr;
      expect(plain).toContain("--format");
      expect(plain).not.toContain(ansi);
      expect(colored.stderr).toBe(`${lightError}${plain.trimEnd()}\x1b[39m\n`);
      expect(run(args, { NO_COLOR: "1" }).stderr).toBe(plain);
      expect(run([...args, "--help", "--no-color"]).stderr).toBe(plain);
    }

    await writeProjectConfig('{"color":{"theme":"light"}}');
    for (const command of ["inspect", "doctor"]) {
      expect(run([command, "--format=raw"]).stderr).toStartWith(lightError);
    }

    await writeProjectConfig('{"color":{"enabled":false}}');
    for (const command of ["inspect", "doctor"]) {
      const stderr = run([command, "--color-theme=light", "--format=raw"]).stderr;
      expect(stderr).toStartWith("error: ");
      expect(stderr).not.toContain(ansi);
    }
  });

  test("missing subcommand option values preserve color flags and the delimiter", async () => {
    const { run } = await fixture();
    const missingFormat = "error: `--format` requires a value.";
    const lightError = "\x1b[38;2;165;38;38m";

    for (const command of ["inspect", "doctor"]) {
      const unsupported = `error: \`--bogus\` is not supported by \`${command}\`.`;
      for (const [args, expected] of [
        [["--format", "--no-color"], missingFormat],
        [
          ["--color-theme=light", "--format", "--", "--no-color"],
          `${lightError}${missingFormat}\x1b[39m`,
        ],
        [["--bogus", "--format", "--no-color"], unsupported],
        [["--format", "--color-theme", "light"], `${lightError}${missingFormat}\x1b[39m`],
        [["--color-theme", "--no-color"], "error: `--color-theme` must be `dark` or `light`."],
      ] as const) {
        const result = run([command, ...args]);
        expect(result.status).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).toBe(`${expected}\n`);
      }
    }

    const freeForm = validateInspectInvocation([
      "bun",
      bin,
      "inspect",
      "--regex",
      "--no-color",
      "hello",
    ]);
    expect(freeForm).toMatchObject({ ok: true, regex: "--no-color" });
    expect(freeForm.ok && !freeForm.help && freeForm.color).toEqual({});

    expect(run(["inspect", "--path-mode", "--no-color"]).stderr).toBe(
      "error: `--path-mode` requires a value.\n",
    );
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
    expect(run(["--version", "--no-color"]).stdout).not.toContain(ansi);

    const doctor = run(doctorArgs);
    expect(doctor.status).toBe(baseline.status);
    expect(JSON.parse(doctor.stdout)).toEqual(JSON.parse(baseline.stdout));
    expect(doctor.stderr.split("\n").filter(Boolean)).toHaveLength(1);
    expect(doctor.stderr).toContain("color.theme");
    expect(doctor.stderr).not.toContain(ansi);
    expect(run(["doctor", "--color-theme=light"]).stdout).toContain("\x1b[38;2;");
    expect(run(["doctor", "--color-theme=light", "--no-color"]).stdout).not.toContain(ansi);

    for (const args of [["hello"], ["inspect", "hello"]]) {
      const invalid = run(args);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("color.theme");
    }
  });

  test("count and batch use the selected styles and keep machine-readable output plain", async () => {
    const { run, writeProjectConfig } = await fixture();
    await writeProjectConfig('{"color":{"theme":"light"}}');
    const section = run(["--section", "content", "hello world"]);
    expect(section.status).toBe(0);
    expect(section.stdout).toContain(lightAccent);
    expect(run(["--section", "content", "--no-color", "hello world"]).stdout).not.toContain(ansi);
    expect(run(["--format", "raw", "hello world"]).stdout).toBe("2\n");
    const json = run(["--format", "json", "hello world"]);
    expect(json.stdout).not.toContain(ansi);
    expect(JSON.parse(json.stdout).total).toBe(2);

    const batchArgs = ["--jobs", "999", "--path", "wc-intl-seg.config.json"];
    const batch = run(batchArgs);
    expect(batch.status).toBe(0);
    expect(batch.stderr).toContain("\x1b[38;2;128;84;0m");
    const plainBatch = run(["--no-color", ...batchArgs]);
    expect(plainBatch.stderr).toContain("Warning:");
    expect(plainBatch.stderr).not.toContain(ansi);
    const rawBatch = run(["--format", "raw", ...batchArgs]);
    expect(rawBatch.stdout).not.toContain(ansi);
    expect(rawBatch.stdout.trim()).toMatch(/^\d+$/);
  });

  for (const format of ["toml", "jsonc", "json"] as const) {
    test(`loads the ${format.toUpperCase()} example and applies color overrides`, async () => {
      const { loadConfig, run, writeProjectConfig } = await fixture();
      const source = new URL(`../examples/wc-config/wc-intl-seg.config.${format}`, import.meta.url);
      const example = await readFile(source, "utf8");
      const themePrefix = format === "toml" ? "theme = " : '"theme": ';
      const dark = `${themePrefix}"dark"`;
      const light = `${themePrefix}"light"`;
      const plain =
        format === "toml" ? `${light}\nenabled = false` : `${light},\n    "enabled": false`;

      await writeProjectConfig(example, format);
      const resolved = await loadConfig();
      expect(resolved.files.map((file) => file.format)).toEqual([format]);
      expect(resolved.config.color).toEqual({ theme: "dark" });
      expect(run(["--version"]).stdout).toContain(darkAccent);

      await writeProjectConfig(example.replace(dark, light), format);
      expect(run(["--version"]).stdout).toContain(lightAccent);

      await writeProjectConfig(example.replace(dark, plain), format);
      expect((await loadConfig()).config.color).toEqual({ theme: "light", enabled: false });
      const disabled = run(["--version"]);
      expect(disabled.status).toBe(0);
      expect(disabled.stdout).toContain("word-counter ver.");
      expect(disabled.stdout).not.toContain(ansi);
    });
  }
});
