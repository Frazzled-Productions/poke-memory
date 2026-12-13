// Forcing function for the zero-tests-run guard (#2435). The `Preview auth
// specs` job went green having run nothing, because Playwright exits 0 when
// every test skips itself. `scripts/check-playwright-ran.mjs` reads the run's
// JSON report and fails the job when no test ran; these cases pin both the
// counting and the process exit code, so the guard cannot be softened into a
// no-op. The `stats` keys and shapes mirror a real report from a run against
// the preview Worker (`stats: { expected: 6, skipped: 12, unexpected: 0,
// flaky: 0 }`), which is the shape the job's own Playwright run writes.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { ranNothing, summary, testsRun } from "./check-playwright-ran.mjs";

const SCRIPT = resolve(fileURLToPath(new URL("./check-playwright-ran.mjs", import.meta.url)));

const dir = mkdtempSync(join(tmpdir(), "check-playwright-ran-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/**
 * Run the guard CLI against a report written to a temp file.
 * @param {unknown} report
 * @returns {{ status: number, output: string }}
 */
function runGuard(report) {
  const file = join(dir, `report-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, JSON.stringify(report));
  try {
    const output = execFileSync(process.execPath, [SCRIPT, file], {
      encoding: "utf8",
      // Keep the guard's own stderr out of the test log; it is asserted on below.
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, output };
  } catch (error) {
    return { status: error.status ?? -1, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

describe("check-playwright-ran", () => {
  it("counts the tests that ran, not the ones that skipped", () => {
    const previewRun = { stats: { expected: 6, flaky: 0, skipped: 12, unexpected: 0 } };
    expect(testsRun(previewRun)).toBe(6);
    expect(ranNothing(previewRun)).toBe(false);
    expect(runGuard(previewRun)).toMatchObject({ status: 0 });
  });

  it("fails a report where every test skipped, the #2435 case", () => {
    // The shape the preview job produced: twelve skips, nothing run.
    const allSkipped = { stats: { expected: 0, flaky: 0, skipped: 12, unexpected: 0 } };
    expect(testsRun(allSkipped)).toBe(0);
    expect(ranNothing(allSkipped)).toBe(true);
    const { status, output } = runGuard(allSkipped);
    expect(status).toBe(1);
    expect(output).toContain("no test ran");
    expect(output).toContain("skipped 12");
  });

  it("counts a flaky pass as a run, because the test did execute", () => {
    expect(ranNothing({ stats: { expected: 0, flaky: 6, skipped: 12 } })).toBe(false);
    expect(runGuard({ stats: { expected: 0, flaky: 6, skipped: 12 } })).toMatchObject({ status: 0 });
  });

  it("fails closed on a report it cannot read", () => {
    expect(ranNothing(null)).toBe(true);
    expect(ranNothing({})).toBe(true);
    expect(ranNothing("not a report")).toBe(true);
    expect(runGuard({})).toMatchObject({ status: 1 });
  });

  it("counts a value that is not a number as nothing ran", () => {
    // Playwright writes numbers; anything else is a report this script cannot
    // trust, and `"0" + 0` would otherwise read as a run.
    expect(testsRun({ stats: { expected: "6", flaky: 0 } })).toBe(0);
    expect(ranNothing({ stats: { expected: "6", flaky: 0 } })).toBe(true);
    expect(testsRun({ stats: { expected: Number.NaN, flaky: 0 } })).toBe(0);
  });

  it("counts a negative count as nothing ran, not as a run", () => {
    // `Number.isFinite(-1)` is true, so a negative would otherwise read as a
    // run and let a report the guard cannot trust through.
    expect(testsRun({ stats: { expected: -1, flaky: 0 } })).toBe(0);
    expect(ranNothing({ stats: { expected: -1, flaky: 0 } })).toBe(true);
    expect(runGuard({ stats: { expected: -1, flaky: 0 } })).toMatchObject({ status: 1 });
  });

  it("names every count in the summary line", () => {
    expect(summary({ stats: { expected: 6, flaky: 0, skipped: 12, unexpected: 1 } })).toBe(
      "expected 6, flaky 0, skipped 12, unexpected 1",
    );
    expect(summary({})).toBe("expected 0, flaky 0, skipped 0, unexpected 0");
    // A count it cannot read reads as 0, so the line never shows a run the
    // guard did not accept as one.
    expect(summary({ stats: { expected: "6", skipped: 12 } })).toBe(
      "expected 0, flaky 0, skipped 12, unexpected 0",
    );
  });
});
