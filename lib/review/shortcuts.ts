import type { Grade } from "@/lib/srs/scheduler";

export type KeyEventSnapshot = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

export type PracticeShortcutContext = {
  isTextInputFocused: boolean;
  isLanguagePanelOpen: boolean;
  isActivatableFocused: boolean;
  canShowShortcutsOverlay: boolean;
  revealed: boolean;
  revealing: boolean;
  grading: boolean;
};

export type PracticeShortcutAction =
  | { kind: "none" }
  | { kind: "close-shortcuts" }
  | { kind: "open-shortcuts" }
  | { kind: "reveal" }
  | { kind: "grade"; grade: Grade };

export type UndoShortcutContext = {
  hasUndoSnapshot: boolean;
  grading: boolean;
  isTextInputFocused: boolean;
  isLanguagePanelOpen: boolean;
};

/**
 * 1/2/4/5 -> Again/Hard/Good/Easy, plus 3 as an alias for 4 (Good) to match
 * 1/2/3/4 muscle memory from other SRS apps.
 */
const GRADE_KEY_MAP: Readonly<Record<string, Grade>> = {
  "1": 1,
  "2": 2,
  "3": 4,
  "4": 4,
  "5": 5,
};

/**
 * True when Cmd, Ctrl, or Alt is held. Shift is excluded here so Shift+/ can
 * still produce `?` on layouts that require Shift for `?`; digit grading
 * rejects Shift separately so grade keys require no modifiers (#2349).
 */
export function hasPrimaryModifier(
  event: Pick<KeyEventSnapshot, "metaKey" | "ctrlKey" | "altKey">,
): boolean {
  return event.metaKey || event.ctrlKey || event.altKey;
}

/**
 * Pure decision function for Practice keyboard shortcuts (#1060, #2349).
 *
 * Rules:
 * - Never acts while a text input is focused or the language switcher is open.
 * - Never acts on Cmd/Ctrl/Alt chords (browser tab shortcuts like Cmd+1 must
 *   pass through untouched).
 * - Escape closes the shortcut overlay.
 * - `?` opens the shortcut overlay ONLY when the active Practice view mounts it
 *   (Shift is permitted so Shift+/ works).
 * - Space / Enter reveal when unrevealed, not revealing, and no button/link has focus.
 * - Digits 1-5 grade only when revealed, not mid-grade, and no modifier
 *   (including Shift) is held.
 */
export function decidePracticeShortcut(
  event: KeyEventSnapshot,
  ctx: PracticeShortcutContext,
): PracticeShortcutAction {
  if (ctx.isTextInputFocused || ctx.isLanguagePanelOpen) {
    return { kind: "none" };
  }

  if (hasPrimaryModifier(event)) {
    return { kind: "none" };
  }

  if (event.key === "Escape") {
    return { kind: "close-shortcuts" };
  }

  if (event.key === "?") {
    return ctx.canShowShortcutsOverlay ? { kind: "open-shortcuts" } : { kind: "none" };
  }

  if (
    (event.key === " " || event.key === "Enter") &&
    !ctx.revealed &&
    !ctx.revealing &&
    !ctx.isActivatableFocused
  ) {
    return { kind: "reveal" };
  }

  if (ctx.revealed && !ctx.grading && !event.shiftKey) {
    const grade = GRADE_KEY_MAP[event.key];
    if (grade !== undefined) {
      return { kind: "grade", grade };
    }
  }

  return { kind: "none" };
}

/**
 * Pure decision function for the Cmd/Ctrl+Z undo shortcut (#2349).
 *
 * Leaves native text-field undo untouched whenever a text field is focused or
 * the language switcher panel is open, and ignores Shift/Alt combinations.
 */
export function shouldTriggerUndoShortcut(
  event: KeyEventSnapshot,
  ctx: UndoShortcutContext,
): boolean {
  if (!ctx.hasUndoSnapshot || ctx.grading) return false;
  if (ctx.isTextInputFocused || ctx.isLanguagePanelOpen) return false;
  if (event.shiftKey || event.altKey) return false;
  return (event.key === "z" || event.key === "Z") && (event.metaKey || event.ctrlKey);
}

type EditableLikeElement = {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => { getAttribute: (name: string) => string | null } | null;
};

/**
 * True when `el` is (or sits inside) an editable form control or
 * contentEditable surface. Checks the `contenteditable` attribute as a fallback
 * because jsdom leaves `HTMLElement.isContentEditable` undefined.
 */
export function isEditableElement(el: unknown): boolean {
  if (!el || typeof el !== "object") return false;
  const node = el as EditableLikeElement;
  const tag = typeof node.tagName === "string" ? node.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (node.isContentEditable === true) return true;
  if (typeof node.closest === "function") {
    const host = node.closest("[contenteditable]");
    if (host) {
      const attr = host.getAttribute("contenteditable")?.toLowerCase();
      if (attr === "" || attr === "true" || attr === "plaintext-only") return true;
    }
  }
  return false;
}

/**
 * True when either the currently focused element or the keyboard event's target
 * is an editable field.
 */
export function isTextInputEvent(
  event: { target: EventTarget | null },
  activeElement: unknown,
): boolean {
  return isEditableElement(activeElement) || isEditableElement(event.target);
}
