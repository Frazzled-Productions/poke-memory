import { describe, it, expect, vi } from "vitest";
import { createRng } from "@/lib/testing/property";
import {
  DEFAULT_SHARE_FILENAME,
  executeShare,
  isShareAbortError,
  type ShareEnvironment,
  type SharePayload,
} from "./shareFallback";

const SAMPLE_TEXT = "poke-memory · 2026-05-12\n7-day streak";

describe("isShareAbortError (#2340)", () => {
  it("recognises DOMException, Error subclasses, and cross-realm objects named AbortError", () => {
    expect(isShareAbortError(new DOMException("User cancelled", "AbortError"))).toBe(true);

    const err = new Error("User cancelled");
    err.name = "AbortError";
    expect(isShareAbortError(err)).toBe(true);

    expect(isShareAbortError({ name: "AbortError", message: "cancelled" })).toBe(true);
  });

  it("rejects non-AbortError errors and primitive values", () => {
    expect(isShareAbortError(new DOMException("Not allowed", "NotAllowedError"))).toBe(false);
    expect(isShareAbortError(new TypeError("Invalid share data"))).toBe(false);
    expect(isShareAbortError(new Error("AbortError"))).toBe(false);
    expect(isShareAbortError({ name: "NotAllowedError" })).toBe(false);
    expect(isShareAbortError({})).toBe(false);
    expect(isShareAbortError(null)).toBe(false);
    expect(isShareAbortError(undefined)).toBe(false);
    expect(isShareAbortError("AbortError")).toBe(false);
    expect(isShareAbortError(42)).toBe(false);
  });
});

describe("executeShare (#2340)", () => {
  it("returns shared-file on Path 1 when file sharing succeeds", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const share = vi.fn().mockResolvedValue(undefined);
    const downloadBlob = vi.fn();
    const writeClipboard = vi.fn().mockResolvedValue(undefined);

    const outcome = await executeShare(
      { blob, text: SAMPLE_TEXT },
      { canShare: () => true, share, downloadBlob, writeClipboard },
    );

    expect(outcome).toBe("shared-file");
    expect(share).toHaveBeenCalledOnce();
    const payload = share.mock.calls[0][0] as { files: File[] };
    expect(payload.files[0]).toBeInstanceOf(File);
    expect(payload.files[0].name).toBe(DEFAULT_SHARE_FILENAME);
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it("returns cancelled on Path 1 AbortError without falling back", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const share = vi.fn().mockRejectedValue(new DOMException("cancelled", "AbortError"));
    const downloadBlob = vi.fn();
    const writeClipboard = vi.fn().mockResolvedValue(undefined);

    const outcome = await executeShare(
      { blob, text: SAMPLE_TEXT },
      { canShare: () => true, share, downloadBlob, writeClipboard },
    );

    expect(outcome).toBe("cancelled");
    expect(share).toHaveBeenCalledOnce();
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it("skips Path 2 and falls back to PNG download when Path 1 rejects with a non-AbortError", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const share = vi.fn().mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    const downloadBlob = vi.fn();
    const writeClipboard = vi.fn().mockResolvedValue(undefined);

    const outcome = await executeShare(
      { blob, text: SAMPLE_TEXT },
      { canShare: () => true, share, downloadBlob, writeClipboard },
    );

    expect(outcome).toBe("downloaded");
    expect(share).toHaveBeenCalledOnce();
    expect(downloadBlob).toHaveBeenCalledWith(blob, DEFAULT_SHARE_FILENAME);
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it("returns cancelled on Path 2 AbortError without downloading the PNG or copying text", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const share = vi.fn().mockRejectedValue(new DOMException("cancelled", "AbortError"));
    const downloadBlob = vi.fn();
    const writeClipboard = vi.fn().mockResolvedValue(undefined);

    const outcome = await executeShare(
      { blob, text: SAMPLE_TEXT },
      { canShare: () => false, share, downloadBlob, writeClipboard },
    );

    expect(outcome).toBe("cancelled");
    expect(share).toHaveBeenCalledOnce();
    expect(share).toHaveBeenCalledWith({ text: SAMPLE_TEXT });
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(writeClipboard).not.toHaveBeenCalled();
  });

  it("falls back to PNG download and then clipboard when Path 2 rejects with a non-AbortError", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const share = vi.fn().mockRejectedValue(new TypeError("invalid"));
    const downloadBlob = vi.fn(() => {
      throw new Error("download failed");
    });
    const writeClipboard = vi.fn().mockResolvedValue(undefined);

    const outcome = await executeShare(
      { blob, text: SAMPLE_TEXT },
      { canShare: () => false, share, downloadBlob, writeClipboard },
    );

    expect(outcome).toBe("copied");
    expect(downloadBlob).toHaveBeenCalledOnce();
    expect(writeClipboard).toHaveBeenCalledWith(SAMPLE_TEXT);
  });

  it("returns error when clipboard write rejects or is unavailable", async () => {
    const failingClipboard = await executeShare(
      { blob: null, text: SAMPLE_TEXT },
      { writeClipboard: vi.fn().mockRejectedValue(new Error("denied")) },
    );
    expect(failingClipboard).toBe("error");

    const missingClipboard = await executeShare({ blob: null, text: SAMPLE_TEXT }, {});
    expect(missingClipboard).toBe("error");
  });

  it("falls back gracefully in a headless node environment with no injected env", async () => {
    const outcome = await executeShare({ blob: null, text: SAMPLE_TEXT });
    expect(outcome).toBe("error");
  });
});

describe("executeShare - seeded invariants (#2340)", () => {
  type ShareBehaviour =
    | "resolve"
    | "abort-dom"
    | "abort-error"
    | "abort-plain"
    | "not-allowed"
    | "type-error"
    | "error-named-abort-message"
    | "reject-string";

  const SHARE_BEHAVIOURS: readonly ShareBehaviour[] = [
    "resolve",
    "abort-dom",
    "abort-error",
    "abort-plain",
    "not-allowed",
    "type-error",
    "error-named-abort-message",
    "reject-string",
  ];

  function makeRejection(behaviour: Exclude<ShareBehaviour, "resolve">): unknown {
    switch (behaviour) {
      case "abort-dom":
        return new DOMException("Share cancelled", "AbortError");
      case "abort-error": {
        const err = new Error("Share cancelled");
        err.name = "AbortError";
        return err;
      }
      case "abort-plain":
        return { name: "AbortError" };
      case "not-allowed":
        return new DOMException("Not allowed", "NotAllowedError");
      case "type-error":
        return new TypeError("Share failed");
      case "error-named-abort-message":
        return new Error("AbortError");
      case "reject-string":
        return "AbortError";
    }
  }

  function isAbortBehaviour(behaviour: ShareBehaviour): boolean {
    return (
      behaviour === "abort-dom" ||
      behaviour === "abort-error" ||
      behaviour === "abort-plain"
    );
  }

  it("preserves cancellation, single-sheet, and fallback invariants across 1,000 seeded environments", async () => {
    const rng = createRng(2340_2026);
    const sampleBlob = new Blob(["png"], { type: "image/png" });

    for (let i = 0; i < 1000; i++) {
      const hasBlob = rng.bool();
      const hasCanShare = rng.bool();
      const canShareResult = rng.bool();
      const hasShare = rng.bool();
      const shareBehaviour = rng.pick(SHARE_BEHAVIOURS);
      const hasDownload = rng.bool();
      const downloadThrows = rng.bool();
      const hasClipboard = rng.bool();
      const clipboardRejects = rng.bool();

      const shareCalls: SharePayload[] = [];
      let downloadCalls = 0;
      let clipboardCalls = 0;

      const env: ShareEnvironment = {
        canShare: hasCanShare ? () => canShareResult : undefined,
        share: hasShare
          ? async (payload) => {
              shareCalls.push(payload);
              if (shareBehaviour === "resolve") return;
              throw makeRejection(shareBehaviour);
            }
          : undefined,
        downloadBlob: hasDownload
          ? () => {
              downloadCalls += 1;
              if (downloadThrows) throw new Error("download failed");
            }
          : undefined,
        writeClipboard: hasClipboard
          ? async (text) => {
              clipboardCalls += 1;
              expect(text).toBe(SAMPLE_TEXT);
              if (clipboardRejects) throw new Error("clipboard failed");
            }
          : undefined,
      };

      const outcome = await executeShare(
        { blob: hasBlob ? sampleBlob : null, text: SAMPLE_TEXT },
        env,
      );

      // Invariant 1: Never open more than one Web Share sheet per click.
      expect(shareCalls.length).toBeLessThanOrEqual(1);

      const willTryFileShare = hasBlob && hasCanShare && canShareResult && hasShare;
      const willTryTextShare = !willTryFileShare && hasShare;
      const willTryShare = willTryFileShare || willTryTextShare;

      // Invariant 2: Payload shape matches capability.
      if (willTryFileShare) {
        expect(shareCalls).toHaveLength(1);
        expect("files" in shareCalls[0]).toBe(true);
      } else if (willTryTextShare) {
        expect(shareCalls).toHaveLength(1);
        expect(shareCalls[0]).toEqual({ text: SAMPLE_TEXT });
      } else {
        expect(shareCalls).toHaveLength(0);
      }

      // Invariant 3: Successful share stops immediately.
      if (willTryShare && shareBehaviour === "resolve") {
        expect(outcome).toBe(willTryFileShare ? "shared-file" : "shared-text");
        expect(downloadCalls).toBe(0);
        expect(clipboardCalls).toBe(0);
        continue;
      }

      // Invariant 4 (#2340): AbortError on EITHER file or text share stops quietly
      // with zero downloads and zero clipboard writes.
      if (willTryShare && isAbortBehaviour(shareBehaviour)) {
        expect(outcome).toBe("cancelled");
        expect(downloadCalls).toBe(0);
        expect(clipboardCalls).toBe(0);
        continue;
      }

      // Invariant 5: Otherwise, PNG download runs if blob + downloadBlob exist.
      if (hasBlob && hasDownload) {
        expect(downloadCalls).toBe(1);
        if (!downloadThrows) {
          expect(outcome).toBe("downloaded");
          expect(clipboardCalls).toBe(0);
          continue;
        }
      } else {
        expect(downloadCalls).toBe(0);
      }

      // Invariant 6: Clipboard fallback runs if download was skipped or threw.
      if (hasClipboard) {
        expect(clipboardCalls).toBe(1);
        expect(outcome).toBe(clipboardRejects ? "error" : "copied");
      } else {
        expect(clipboardCalls).toBe(0);
        expect(outcome).toBe("error");
      }
    }
  });
});
