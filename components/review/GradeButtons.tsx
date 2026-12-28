"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Grade } from "@/lib/review/session";
import { triggerHaptic } from "@/lib/review/haptic";
import { useHapticSwitch } from "@/components/review/useHapticSwitch";
import { sectionHeadingSm } from "@/lib/utils/class-names";
import { GRADE_CLASSES, GRADE_KEY_BY_VALUE } from "@/lib/theme/grade-palette";

type Props = {
  onGrade: (grade: Grade) => void;
  disabled?: boolean;
  previews?: Partial<Record<Grade, string>>;
  /**
   * When provided together, the parent controls the shortcuts overlay open
   * state (e.g. so the `?` keyboard shortcut in ReviewSession can open it).
   * Leave both undefined to let GradeButtons manage its own open/close state.
   */
  showShortcuts?: boolean;
  onOpenShortcuts?: () => void;
  onCloseShortcuts?: () => void;
};

type GradeOption = {
  grade: Grade;
  label: string;
  /** The key shown as a desktop keycap hint; matches the overlay rows. */
  keycap: string;
};

export function KeyboardShortcutsOverlay({ onClose }: { onClose: () => void }) {
  const t = useTranslations("practice");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // The parent passes a fresh callback each render; the ref keeps the key
  // listener registered once, in its original position.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Keyboard shortcut rows shown in the help overlay. Key `3` is listed alongside
  // `4` as an alias for Good, matching the common 1/2/3/4 muscle memory from other
  // SRS apps - the keydown handler in ReviewSession accepts both.
  const SHORTCUT_ROWS: { keys: string; action: string }[] = [
    { keys: "Space / Enter", action: t("keyboardShortcuts.revealCard") },
    { keys: "1", action: t("keyboardShortcuts.gradeAgain") },
    { keys: "2", action: t("keyboardShortcuts.gradeHard") },
    { keys: "3 / 4", action: t("keyboardShortcuts.gradeGood") },
    { keys: "5", action: t("keyboardShortcuts.gradeEasy") },
    { keys: "⌘Z / Ctrl+Z", action: t("undoLastGradeAriaLabel") },
    { keys: "?", action: t("keyboardShortcuts.showOverlay") },
    { keys: "Esc", action: t("keyboardShortcuts.closeOverlay") },
  ];

  // Focus the close button on open and hand focus back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // The overlay holds the keyboard. A capture-phase listener on window runs
  // before every bubble-phase shortcut listener (ReviewSession's reveal, grade
  // and undo keys), so nothing reaches the card behind the dialog.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab") {
        // The close button is the only focusable control in the dialog.
        e.preventDefault();
        closeRef.current?.focus();
        return;
      }
      e.stopImmediatePropagation();
      // Leave browser chords alone, and let Space / Enter still press a
      // focused button inside the dialog.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLButtonElement && dialogRef.current?.contains(e.target)) return;
      if (e.key === " " || e.key === "Enter" || /^[0-9]$/.test(e.key)) e.preventDefault();
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    // Backdrop - click-away closes.
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("keyboardShortcuts.title")}
        // Focusable so a click on the panel keeps focus inside the dialog.
        tabIndex={-1}
        // Stop click bubbling so clicking inside the panel does not close it.
        onClick={(e) => e.stopPropagation()}
        className="relative mx-4 max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl bg-surface-raised p-6 text-surface-fg shadow-xl border border-[var(--theme-secondary)] focus:outline-none"
      >
        <button
          ref={closeRef}
          type="button"
          aria-label={t("keyboardShortcuts.closeAriaLabel")}
          onClick={onClose}
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-md text-surface-muted hover:text-surface-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
        >
          <span aria-hidden="true" className="block text-lg leading-none">
            &#x2715;
          </span>
        </button>

        <h2 className={`mb-4 pr-10 ${sectionHeadingSm}`}>
          {t("keyboardShortcuts.title")}
        </h2>

        <table className="w-full text-sm">
          <tbody>
            {SHORTCUT_ROWS.map(({ keys, action }) => (
              <tr
                key={keys}
                className="border-b border-zinc-100 dark:border-zinc-800 last:border-0"
              >
                <td className="py-2 pr-4">
                  <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {keys}
                  </kbd>
                </td>
                <td className="py-2 text-surface-muted">
                  {action}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="mt-4 text-xs text-surface-muted">
          {t("keyboardShortcuts.inactiveNote")}
        </p>
      </div>
    </div>
  );
}

export function GradeButtons({
  onGrade,
  disabled = false,
  previews,
  showShortcuts: showShortcutsControlled,
  onOpenShortcuts,
  onCloseShortcuts,
}: Props) {
  const t = useTranslations("practice");

  // Fills come from the shared grade palette; the ring and shadow keep each
  // button's edge clear against any mascot-tinted backdrop.
  const GRADE_OPTIONS: GradeOption[] = [
    { grade: 1, label: t("again"), keycap: "1" },
    { grade: 2, label: t("hard"), keycap: "2" },
    { grade: 4, label: t("good"), keycap: "4" },
    { grade: 5, label: t("easy"), keycap: "5" },
  ];

  // Local open/close state, used when the parent does not provide controlled props.
  const [showShortcutsLocal, setShowShortcutsLocal] = useState(false);

  // iOS haptic switch - hidden off-screen element toggled to trigger a system
  // haptic on iOS 17.4+ (Mobile Safari supports `<input switch>`). Fully inert
  // to keyboard and assistive tech via aria-hidden + tabIndex={-1}.
  const hapticSwitchId = useId();
  const { labelRef: hapticLabelRef, triggerIosHaptic } = useHapticSwitch();

  const isControlled = showShortcutsControlled !== undefined;
  const overlayOpen = isControlled ? showShortcutsControlled : showShortcutsLocal;

  const handleOpen = () => {
    if (isControlled) {
      onOpenShortcuts?.();
    } else {
      setShowShortcutsLocal(true);
    }
  };

  const handleClose = () => {
    if (isControlled) {
      onCloseShortcuts?.();
    } else {
      setShowShortcutsLocal(false);
    }
  };

  return (
    <>
      {/* Grade buttons group - role="group" scopes the accessible name to the
          four grade buttons only. The `?` hint button is a sibling outside this
          group so screen readers do not announce it as part of the grading action. */}
      <div className="relative">
        <div
          // grid-cols-4 on mobile guarantees all four buttons share one row at
          // any viewport >= 320 px - the flex-wrap layout previously bumped
          // Easy to a second line at 402 px (iPhone 17 Pro) because the
          // per-button `min-w-[80px]` plus gaps overshot the available width
          // by ~10 px. The flex fallback at sm+ keeps the tablet/desktop
          // layout untouched.
          className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:justify-center sm:gap-3 rounded-xl bg-surface-raised p-2 sm:p-3 shadow-sm border border-[var(--theme-secondary)]"
          role="group"
          aria-label={t("gradeYourAnswer")}
        >
          {GRADE_OPTIONS.map(({ grade, label, keycap }) => (
            <button
              key={grade}
              type="button"
              disabled={disabled}
              onClick={() => {
                triggerHaptic(grade, triggerIosHaptic);
                onGrade(grade);
              }}
              className={[
                // min-w lifted off on mobile so the grid-cols-4 layout above
                // can shrink each button to 1/4 of the row instead of forcing
                // a wrap. sm+ restores the 80 px floor that the wrap layout
                // expects on tablet/desktop.
                "relative min-h-[44px] min-w-0 sm:min-w-[80px] rounded-lg px-3 sm:px-5 py-2",
                "text-sm font-semibold tracking-wide",
                // Always-on outline + shadow so buttons keep their edge against
                // any mascot-tinted card backdrop.
                "ring-1 ring-black/15 dark:ring-white/20",
                "shadow-md",
                // Bevelled edge that flattens when pressed.
                "border-b-2 border-black/20 active:translate-y-px active:border-b",
                "transition-colors motion-safe:transition-all duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
                "disabled:opacity-50 disabled:cursor-not-allowed",
                GRADE_CLASSES[GRADE_KEY_BY_VALUE[grade]].button,
              ].join(" ")}
            >
              <span className="block leading-tight">{label}</span>
              {previews?.[grade] && (
                <span className="block text-xs font-normal opacity-90 tabular-nums mt-0.5 leading-none">
                  {previews[grade]}
                </span>
              )}
              <kbd
                aria-hidden="true"
                className="absolute right-1 top-1 hidden rounded bg-black/25 px-1 font-mono text-[10px] font-normal leading-4 [@media(hover:hover)]:inline-block"
              >
                {keycap}
              </kbd>
            </button>
          ))}
        </div>

        {/* Keyboard shortcut hint - a sibling of the grade group, not inside it,
            so it is not announced as part of "Grade your answer". Positioned
            absolutely relative to the outer wrapper. Hidden on small viewports. */}
        <button
          type="button"
          aria-label={t("showKeyboardShortcuts")}
          onClick={handleOpen}
          className="absolute -top-3 -right-3 hidden sm:flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-500 shadow-sm [@media(hover:hover)]:hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground dark:bg-zinc-800 dark:text-zinc-400 [@media(hover:hover)]:dark:hover:bg-zinc-700"
        >
          ?
        </button>
      </div>

      {/* Render the overlay only in uncontrolled mode. When the parent
          provides showShortcuts/onCloseShortcuts it owns the overlay and
          renders it at a higher level (e.g. so the `?` key works even
          before the card is revealed). */}
      {!isControlled && overlayOpen && <KeyboardShortcutsOverlay onClose={handleClose} />}

      {/* Hidden iOS haptic switch - toggling this element via a label click
          triggers a system haptic on iOS 17.4+ (Mobile Safari supports the
          `switch` attribute on checkboxes). Fully inert to AT and keyboard:
          aria-hidden, tabIndex={-1}, positioned off-screen. Rendered
          unconditionally so the label ref is always valid; the trigger function
          is only called when `supportsSwitchHaptic()` is true. */}
      {/* `switch` is an iOS-only non-standard attribute not yet in React's type
          definitions - cast through unknown to avoid the no-explicit-any rule. */}
      <input
        id={hapticSwitchId}
        type="checkbox"
        {...({ switch: "" } as unknown as React.InputHTMLAttributes<HTMLInputElement>)}
        aria-hidden="true"
        tabIndex={-1}
        readOnly
        className="absolute -left-[9999px] pointer-events-none opacity-0"
      />
      <label
        ref={hapticLabelRef}
        htmlFor={hapticSwitchId}
        aria-hidden="true"
        className="absolute -left-[9999px] pointer-events-none opacity-0"
      />
    </>
  );
}
