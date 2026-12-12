#!/usr/bin/env node
/**
 * Fail a Playwright run that passed no test (#2435).
 *
 * Playwright exits 0 when every test in a run skips itself, so a run can pass
 * having tested nothing. That is how `preview-upload.yml`'s `Preview auth specs`
 * job reported success: all twelve results were skips, the run passed, and the
 * job went green (issue #2435). A skipped test counts as neither a pass nor a
 * failure, and nothing asserted that at least one test had actually run.
 *
 * This reads the JSON report the job's Playwright run writes (`--add-reporter=json`
 * plus `PLAYWRIGHT_JSON_OUTPUT_FILE`) and exits non-zero when the run passed no
 * test, so the job fails rather than reporting a green run that tested nothing.
 * `stats.expected` counts the tests that passed and `stats.flaky` the ones that
 * passed on a retry; a run with neither ran nothing, whatever `stats.skipped`
 * says. A missing or unreadable report also fails: the job cannot prove a test
 * ran, so it must not claim one did.
 *
 * Run directly: `node scripts/check-playwright-ran.mjs <playwright-report.json>`.
 * Exit code 0 = at least one test ran, 1 = nothing ran or the report is missing
 * or unreadable.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The tests a Playwright JSON report shows as having actually run: the ones
 * that passed, plus the flaky ones that passed on a retry. A skipped test is
 * neither, so a report where every test skipped gives 0. A count that is not a
 * finite number counts as zero, so a report this script cannot trust fails the
 * job rather than passing it.
 * @param {unknown} report a parsed Playwright JSON report
 * @returns {number}
 */
export function testsRun(report) {
  const stats = report?.stats ?? {};
  return count(stats.expected) + count(stats.flaky);
}

/**
 * One count from a report, or 0 when it is not a positive finite number.
 * Playwright writes a non-negative integer, so this only matters for a report
 * from somewhere else, and it fails closed rather than trusting a value it
 * cannot read: a count that is negative, or not a number at all, reads as
 * nothing ran.
 * @param {unknown} value
 * @returns {number}
 */
function count(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Whether a parsed report shows no test ran. Anything that is not an object
 * with a numeric `stats` counts as nothing ran: the guard fails closed rather
 * than trusting a report it cannot read.
 * @param {unknown} report
 * @returns {boolean}
 */
export function ranNothing(report) {
  if (report === null || typeof report !== "object") return true;
  return testsRun(report) === 0;
}

/**
 * A one-line summary of a report's counts, for the log and the failure message.
 * Counts the guard could not read read as 0, so this line never shows a count
 * the guard did not accept as a run.
 * @param {unknown} report
 * @returns {string}
 */
export function summary(report) {
  const stats = report?.stats ?? {};
  return (
    `expected ${count(stats.expected)}, flaky ${count(stats.flaky)}, ` +
    `skipped ${count(stats.skipped)}, unexpected ${count(stats.unexpected)}`
  );
}

function main() {
  const path = process.argv[2];
  if (!path) {
    console.error(
      "check-playwright-ran: give the Playwright JSON report path as the only argument.",
    );
    process.exit(1);
  }
  let report;
  try {
    report = JSON.parse(readFileSync(resolve(path), "utf8"));
  } catch (error) {
    console.error(`check-playwright-ran: cannot read ${path} (${error.message}).`);
    process.exit(1);
  }
  if (ranNothing(report)) {
    console.error(
      `check-playwright-ran: no test ran in ${path} (${summary(report)}). ` +
        "A run that skips every test exits 0 and tests nothing, which is the failure #2435 is " +
        "about, so this job fails instead of reporting success having run nothing.",
    );
    process.exit(1);
  }
  console.log(`check-playwright-ran: OK (${summary(report)}).`);
}

const INVOKED_DIRECTLY =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (INVOKED_DIRECTLY) main();
