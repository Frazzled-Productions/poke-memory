/**
 * Shared 4-path share cascade used by both `ShareTodayButton` and
 * `MilestoneShareButton` (#2340).
 *
 * Priority order:
 *   1. Web Share API file share (PNG image card) - when `canShare({ files })` is truthy.
 *   2. Web Share API text share - when `share` is available and file-share was not attempted.
 *   3. PNG download - when an image blob exists and Web Share is unavailable or failed.
 *   4. Clipboard text copy - last resort.
 *
 * Dismissing either Web Share sheet (`AbortError`) stops quietly without
 * opening another sheet, downloading the PNG, or copying to the clipboard.
 */

export const DEFAULT_SHARE_FILENAME = "poke-memory.png";

export type ShareOutcome =
  | "shared-file"
  | "shared-text"
  | "cancelled"
  | "downloaded"
  | "copied"
  | "error";

export type SharePayload = { files: File[] } | { text: string };

export type ShareEnvironment = {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: SharePayload) => Promise<void>;
  downloadBlob?: (blob: Blob, filename: string) => void;
  writeClipboard?: (text: string) => Promise<void>;
};

export type ShareInput = {
  blob: Blob | null;
  text: string;
  filename?: string;
};

/**
 * Returns true when a Web Share rejection represents the user dismissing the
 * native share sheet (`AbortError`). Checks the `name` property rather than
 * `instanceof Error` alone so cross-realm or WebIDL `DOMException` instances
 * are recognised reliably across browsers.
 */
export function isShareAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

type NavigatorWithShare = Navigator & {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: SharePayload) => Promise<void>;
};

function browserShareEnvironment(): ShareEnvironment {
  const nav = typeof navigator !== "undefined" ? (navigator as NavigatorWithShare) : null;
  return {
    canShare:
      nav !== null && typeof nav.canShare === "function"
        ? (data) => nav.canShare!(data)
        : undefined,
    share:
      nav !== null && typeof nav.share === "function"
        ? (data) => nav.share!(data)
        : undefined,
    downloadBlob:
      typeof document !== "undefined"
        ? (blob, filename) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 0);
          }
        : undefined,
    writeClipboard:
      nav !== null && nav.clipboard
        ? (text) => nav.clipboard.writeText(text)
        : undefined,
  };
}

/**
 * Executes the 4-path share cascade and reports which outcome occurred.
 */
export async function executeShare(
  input: ShareInput,
  env?: ShareEnvironment,
): Promise<ShareOutcome> {
  const { blob, text, filename = DEFAULT_SHARE_FILENAME } = input;
  const activeEnv = env ?? browserShareEnvironment();

  const file =
    blob !== null ? new File([blob], filename, { type: "image/png" }) : null;

  // --- Path 1: Web Share API with PNG file ---
  // Tracks whether the file-share capability was present. When true, we
  // attempted a share sheet - any error (including user dismissal) must not
  // open a second sheet via Path 2.
  let triedFileShare = false;
  if (file !== null && activeEnv.canShare && activeEnv.share && activeEnv.canShare({ files: [file] })) {
    triedFileShare = true;
    try {
      await activeEnv.share({ files: [file] });
      return "shared-file";
    } catch (err) {
      // User dismissed the sheet - stop quietly without downloading or copying.
      if (isShareAbortError(err)) return "cancelled";
      // Any other error (e.g. OS-level failure): fall through to
      // download/clipboard, but do NOT open a second share sheet.
    }
  }

  // --- Path 2: Web Share API text only ---
  // Only reached when file-share capability was absent (canShare returned
  // false or canShare was unavailable). User dismissal (AbortError) stops
  // quietly here too (#2340).
  if (!triedFileShare && activeEnv.share) {
    try {
      await activeEnv.share({ text });
      return "shared-text";
    } catch (err) {
      if (isShareAbortError(err)) return "cancelled";
      // Genuine share failure - fall through to download/clipboard.
    }
  }

  // --- Path 3: PNG download ---
  if (blob !== null && activeEnv.downloadBlob) {
    try {
      activeEnv.downloadBlob(blob, filename);
      return "downloaded";
    } catch {
      // Fall through to clipboard.
    }
  }

  // --- Path 4: Clipboard text copy ---
  if (!activeEnv.writeClipboard) {
    return "error";
  }
  try {
    await activeEnv.writeClipboard(text);
    return "copied";
  } catch {
    return "error";
  }
}
