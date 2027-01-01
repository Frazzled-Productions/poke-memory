import { describe, it, expect } from "vitest";
import {
  decidePracticeShortcut,
  hasPrimaryModifier,
  isEditableElement,
  isTextInputEvent,
  shouldTriggerUndoShortcut,
  type KeyEventSnapshot,
  type PracticeShortcutContext,
  type UndoShortcutContext,
} from "./shortcuts";
import { checkProperty } from "@/lib/testing/property";

const GRADE_KEYS = new Set(["1", "2", "3", "4", "5"]);

function key(
  k: string,
  mods: Partial<Omit<KeyEventSnapshot, "key">> = {},
): KeyEventSnapshot {
  return {
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  };
}

const baseCtx: PracticeShortcutContext = {
  isTextInputFocused: false,
  isLanguagePanelOpen: false,
  isActivatableFocused: false,
  canShowShortcutsOverlay: true,
  revealed: false,
  revealing: false,
  grading: false,
};

const baseUndoCtx: UndoShortcutContext = {
  hasUndoSnapshot: true,
  grading: false,
  isTextInputFocused: false,
  isLanguagePanelOpen: false,
};

describe("lib/review/shortcuts (#2349)", () => {
  it("ignores digits when Cmd, Ctrl, or Alt is held even on a revealed card", () => {
    const revealedCtx = { ...baseCtx, revealed: true };
    for (const digit of ["1", "2", "3", "4", "5"]) {
      expect(decidePracticeShortcut(key(digit, { metaKey: true }), revealedCtx)).toEqual({ kind: "none" });
      expect(decidePracticeShortcut(key(digit, { ctrlKey: true }), revealedCtx)).toEqual({ kind: "none" });
      expect(decidePracticeShortcut(key(digit, { altKey: true }), revealedCtx)).toEqual({ kind: "none" });
    }
    expect(hasPrimaryModifier(key("1"))).toBe(false);
    expect(hasPrimaryModifier(key("1", { shiftKey: true }))).toBe(false);
    expect(hasPrimaryModifier(key("1", { metaKey: true }))).toBe(true);
    expect(hasPrimaryModifier(key("1", { ctrlKey: true }))).toBe(true);
    expect(hasPrimaryModifier(key("1", { altKey: true }))).toBe(true);
  });

  it("rejects Shift+digit (including digit-producing layouts like AZERTY) while preserving Shift+? for help", () => {
    const revealedCtx = { ...baseCtx, revealed: true };
    for (const digit of ["1", "2", "3", "4", "5"]) {
      expect(decidePracticeShortcut(key(digit, { shiftKey: true }), revealedCtx)).toEqual({
        kind: "none",
      });
    }
    expect(decidePracticeShortcut(key("?", { shiftKey: true }), revealedCtx)).toEqual({
      kind: "open-shortcuts",
    });
    expect(
      decidePracticeShortcut(key("?", { shiftKey: true }), {
        ...revealedCtx,
        canShowShortcutsOverlay: false,
      }),
    ).toEqual({ kind: "none" });
  });

  it("maps unmodified 1/2/3/4/5 to Again/Hard/Good/Good/Easy after reveal", () => {
    const revealedCtx = { ...baseCtx, revealed: true };
    expect(decidePracticeShortcut(key("1"), revealedCtx)).toEqual({ kind: "grade", grade: 1 });
    expect(decidePracticeShortcut(key("2"), revealedCtx)).toEqual({ kind: "grade", grade: 2 });
    expect(decidePracticeShortcut(key("3"), revealedCtx)).toEqual({ kind: "grade", grade: 4 });
    expect(decidePracticeShortcut(key("4"), revealedCtx)).toEqual({ kind: "grade", grade: 4 });
    expect(decidePracticeShortcut(key("5"), revealedCtx)).toEqual({ kind: "grade", grade: 5 });
  });

  it("opens shortcuts overlay on ? only when the active screen mounts it and no primary modifier is held", () => {
    expect(decidePracticeShortcut(key("?", { shiftKey: true }), baseCtx)).toEqual({ kind: "open-shortcuts" });
    expect(
      decidePracticeShortcut(key("?", { shiftKey: true }), { ...baseCtx, canShowShortcutsOverlay: false }),
    ).toEqual({ kind: "none" });
    expect(decidePracticeShortcut(key("?", { ctrlKey: true }), baseCtx)).toEqual({ kind: "none" });
  });

  it("leaves Cmd/Ctrl+Z alone in text fields, when language panel is open, or with Shift/Alt", () => {
    expect(shouldTriggerUndoShortcut(key("z", { metaKey: true }), baseUndoCtx)).toBe(true);
    expect(shouldTriggerUndoShortcut(key("Z", { ctrlKey: true }), baseUndoCtx)).toBe(true);
    expect(shouldTriggerUndoShortcut(key("z", { metaKey: true }), { ...baseUndoCtx, isTextInputFocused: true })).toBe(false);
    expect(shouldTriggerUndoShortcut(key("z", { ctrlKey: true }), { ...baseUndoCtx, isLanguagePanelOpen: true })).toBe(false);
    expect(shouldTriggerUndoShortcut(key("z", { metaKey: true, shiftKey: true }), baseUndoCtx)).toBe(false);
    expect(shouldTriggerUndoShortcut(key("z", { ctrlKey: true, altKey: true }), baseUndoCtx)).toBe(false);
    expect(shouldTriggerUndoShortcut(key("z", { metaKey: true }), { ...baseUndoCtx, hasUndoSnapshot: false })).toBe(false);
    expect(shouldTriggerUndoShortcut(key("z", { metaKey: true }), { ...baseUndoCtx, grading: true })).toBe(false);
  });

  it("detects editable targets across inputs, textareas, selects, contentEditable, and nested children", () => {
    expect(isEditableElement(null)).toBe(false);
    expect(isEditableElement("not-an-object")).toBe(false);
    expect(isEditableElement({ tagName: "DIV" })).toBe(false);
    expect(isEditableElement({ tagName: "INPUT" })).toBe(true);
    expect(isEditableElement({ tagName: "TEXTAREA" })).toBe(true);
    expect(isEditableElement({ tagName: "SELECT" })).toBe(true);
    expect(isEditableElement({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(
      isEditableElement({
        tagName: "SPAN",
        closest: () => ({ getAttribute: () => "true" }),
      }),
    ).toBe(true);
    expect(
      isEditableElement({
        tagName: "SPAN",
        closest: () => ({ getAttribute: () => "" }),
      }),
    ).toBe(true);
    expect(
      isEditableElement({
        tagName: "SPAN",
        closest: () => ({ getAttribute: () => "plaintext-only" }),
      }),
    ).toBe(true);
    expect(
      isEditableElement({
        tagName: "SPAN",
        closest: () => ({ getAttribute: () => "false" }),
      }),
    ).toBe(false);

    expect(isTextInputEvent({ target: null }, { tagName: "INPUT" })).toBe(true);
    expect(
      isTextInputEvent({ target: { tagName: "TEXTAREA" } as unknown as EventTarget }, { tagName: "BODY" }),
    ).toBe(true);
    expect(
      isTextInputEvent({ target: { tagName: "BUTTON" } as unknown as EventTarget }, { tagName: "BODY" }),
    ).toBe(false);
  });

  it("satisfies shortcut modifier, focus, and overlay invariants across 1000 seeded combinations", () => {
    const keys = ["1", "2", "3", "4", "5", "6", " ", "Enter", "?", "Escape", "z", "Z", "a", "ArrowLeft"];

    checkProperty(
      { iterations: 1000, seed: 2349 },
      (rng) => {
        const event: KeyEventSnapshot = {
          key: rng.pick(keys),
          metaKey: rng.bool(0.3),
          ctrlKey: rng.bool(0.3),
          altKey: rng.bool(0.25),
          shiftKey: rng.bool(0.3),
        };
        const ctx: PracticeShortcutContext = {
          isTextInputFocused: rng.bool(0.25),
          isLanguagePanelOpen: rng.bool(0.2),
          isActivatableFocused: rng.bool(0.25),
          canShowShortcutsOverlay: rng.bool(0.6),
          revealed: rng.bool(0.5),
          revealing: rng.bool(0.2),
          grading: rng.bool(0.2),
        };
        const undoCtx: UndoShortcutContext = {
          hasUndoSnapshot: rng.bool(0.6),
          grading: ctx.grading,
          isTextInputFocused: ctx.isTextInputFocused,
          isLanguagePanelOpen: ctx.isLanguagePanelOpen,
        };
        return { event, ctx, undoCtx };
      },
      ({ event, ctx, undoCtx }) => {
        const action = decidePracticeShortcut(event, ctx);
        const primaryMod = event.metaKey || event.ctrlKey || event.altKey;
        const anyMod = primaryMod || event.shiftKey;

        // Invariant 1: Primary modifiers (Cmd/Ctrl/Alt), focused text inputs, or open
        // language switcher ALWAYS suppress every Practice shortcut action.
        if (primaryMod || ctx.isTextInputFocused || ctx.isLanguagePanelOpen) {
          expect(action).toEqual({ kind: "none" });
        }

        // Invariant 2: Grading occurs ONLY for completely unmodified digits 1-5
        // (no Cmd/Ctrl/Alt/Shift) on a revealed non-grading card.
        if (action.kind === "grade") {
          expect(anyMod).toBe(false);
          expect(GRADE_KEYS.has(event.key)).toBe(true);
          expect(ctx.revealed).toBe(true);
          expect(ctx.grading).toBe(false);
          expect([1, 2, 4, 5]).toContain(action.grade);
        } else if (
          !anyMod &&
          !ctx.isTextInputFocused &&
          !ctx.isLanguagePanelOpen &&
          ctx.revealed &&
          !ctx.grading &&
          GRADE_KEYS.has(event.key)
        ) {
          throw new Error(`Expected grade action for unmodified digit ${event.key}`);
        }
        if (event.shiftKey && GRADE_KEYS.has(event.key)) {
          expect(action).toEqual({ kind: "none" });
        }

        // Invariant 3: `?` opens shortcuts iff the active view mounts the overlay
        // and no primary modifier / text focus / language panel blocks it (Shift is allowed).
        if (action.kind === "open-shortcuts") {
          expect(event.key).toBe("?");
          expect(ctx.canShowShortcutsOverlay).toBe(true);
          expect(primaryMod).toBe(false);
        }
        if (
          event.key === "?" &&
          !primaryMod &&
          !ctx.isTextInputFocused &&
          !ctx.isLanguagePanelOpen &&
          ctx.canShowShortcutsOverlay
        ) {
          expect(action).toEqual({ kind: "open-shortcuts" });
        }
        if (event.key === "?" && !ctx.canShowShortcutsOverlay) {
          expect(action).toEqual({ kind: "none" });
        }

        // Invariant 4: Undo NEVER fires in text inputs, with language panel open,
        // with Shift/Alt, while grading, or without a live snapshot.
        const undo = shouldTriggerUndoShortcut(event, undoCtx);
        if (
          undoCtx.isTextInputFocused ||
          undoCtx.isLanguagePanelOpen ||
          undoCtx.grading ||
          !undoCtx.hasUndoSnapshot ||
          event.shiftKey ||
          event.altKey
        ) {
          expect(undo).toBe(false);
        }
        if (undo) {
          expect(event.key === "z" || event.key === "Z").toBe(true);
          expect(event.metaKey || event.ctrlKey).toBe(true);
        }
      },
    );
  });
});
