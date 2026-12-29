// Runs the real script in a copy of the project, so what `.next` holds is the
// only thing that changes (#2357).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let project;

beforeEach(() => {
  project = mkdtempSync(path.join(tmpdir(), "build-sw-"));
  mkdirSync(path.join(project, "scripts"));
  mkdirSync(path.join(project, "public"));
  for (const file of ["package.json", "tsconfig.json", "scripts/build-sw.mjs"]) {
    cpSync(path.join(ROOT, file), path.join(project, file));
  }
  writeFileSync(path.join(project, "public", "icon.svg"), "<svg/>");
  for (const dir of ["app", "lib", "node_modules"]) {
    symlinkSync(path.join(ROOT, dir), path.join(project, dir));
  }
});

afterEach(() => rmSync(project, { recursive: true, force: true }));

function build() {
  const run = spawnSync(process.execPath, ["scripts/build-sw.mjs"], { cwd: project, encoding: "utf8" });
  return { status: run.status, output: run.stdout + run.stderr, wrote: existsSync(path.join(project, "public/sw/sw.js")) };
}

describe("build-sw", () => {
  it.each([
    ["is missing", () => {}],
    [
      "has no static files",
      () => {
        mkdirSync(path.join(project, ".next/server"), { recursive: true });
        writeFileSync(path.join(project, ".next/server/page.js"), "");
      },
    ],
  ])("fails and writes no worker when the Next build %s", (_name, arrange) => {
    arrange();
    const { status, output, wrote } = build();
    expect(output).toMatch(/no \/_next\/static\/ files/);
    expect(status).toBe(1);
    expect(wrote).toBe(false);
  }, 60_000);

  it("writes the worker when the Next build is there and excludes lazy seed JSON from precache", () => {
    mkdirSync(path.join(project, ".next/static/chunks"), { recursive: true });
    writeFileSync(path.join(project, ".next/static/chunks/main-abc123.js"), "console.log(1)");
    mkdirSync(path.join(project, "public/pokemon-data"), { recursive: true });
    writeFileSync(path.join(project, "public/pokemon-data/generated-core.json"), "{}");
    writeFileSync(path.join(project, "public/pokemon-data/generated-flavor.json"), "{}");
    writeFileSync(path.join(project, "public/pokemon-data/generated-locale-names.json"), "{}");
    const { status, output, wrote } = build();
    expect(output).toMatch(/manifest injected, OK/);
    expect(status).toBe(0);
    expect(wrote).toBe(true);
    const swBody = readFileSync(path.join(project, "public/sw/sw.js"), "utf8");
    expect(swBody).toContain("/pokemon-data/generated-core.json");
    expect(swBody).not.toContain("generated-flavor.json");
    expect(swBody).not.toContain("generated-locale-names.json");
  }, 60_000);
});
