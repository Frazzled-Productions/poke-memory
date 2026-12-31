"use client";

/**
 * One-time first-visit onboarding modal for the Practice page (#1103).
 *
 * Shows on first load; covers grading mechanics, audio features, and guest
 * storage. Once dismissed the `firstVisitOnboardingDismissed` flag is
 * persisted and the modal never re-opens automatically.
 *
 * Re-openable from Settings ("Show onboarding again").
 *
 * Accessibility notes:
 * - Rendered via createPortal so it sits outside #app-root in the DOM.
 * - While open, #app-root receives `inert` and `aria-hidden` so screen-reader
 *   virtual cursor cannot escape into background content.
 * - Previously focused element is restored on dismiss (WCAG 2.1 SC 2.4.3).
 * - Escape key dismisses; Tab/Shift-Tab cycle is trapped inside the dialog.
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  DEFAULT_ONBOARDING,
  SETTINGS_SAVED_EVENT,
  loadSettings,
  saveSettings,
} from "@/lib/settings/persistence";
import { useAuth } from "@/lib/auth/AuthContext";
import { GRADE_CLASSES, type GradeKey } from "@/lib/theme/grade-palette";
import { POKEDEX_FORM_SPRITE_SIZE } from "@/lib/sprites/sizes";
import { rawSpriteUrl } from "@/lib/sprites/url";
import { MachineTranslationBanner } from "@/components/i18n/MachineTranslationBanner";

/** Pikachu anchors the welcome card; decorative, so it carries no name. */
const HERO_SPECIES_ID = 25;

const GRADE_ORDER: readonly GradeKey[] = ["again", "hard", "good", "easy"];

function StepNumber({ value }: { value: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-raised text-xs font-bold"
    >
      {value}
    </span>
  );
}

type Props = {
  /** Called when the modal closes so the parent can update its state. */
  onDismiss?: () => void;
};

export function FirstVisitOnboardingModal({ onDismiss }: Props) {
  const t = useTranslations("onboarding");
  // null = not yet read from localStorage (SSR / first paint).
  const [open, setOpen] = useState<boolean | null>(null);
  // Whether we have a DOM available (guards createPortal from SSR).
  const [mounted, setMounted] = useState(false);
  const { user, loading: authLoading } = useAuth();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Stores the element that was focused before the modal opened so focus can
  // be returned there on dismiss (WCAG 2.1 SC 2.4.3).
  const prevFocusRef = useRef<HTMLElement | null>(null);

  // Confirm DOM is available before using createPortal.
  useEffect(() => {
    setMounted(true);
  }, []);

  // Read the persisted flag once auth has resolved so we know whether to
  // surface the guest-storage section.
  useEffect(() => {
    const sync = () => {
      const settings = loadSettings();
      const dismissed =
        settings.onboarding?.firstVisitOnboardingDismissed ?? false;
      setOpen(!dismissed);
    };
    sync();
    window.addEventListener(SETTINGS_SAVED_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_SAVED_EVENT, sync);
  }, []);

  // Wait until DOM is mounted and auth has resolved before displaying the
  // dialog so the optional guest-storage section is known on first paint.
  // Rendering the dialog while authLoading is true and then inserting the
  // guest-storage section once auth settles shifts the centred <dialog>
  // vertically (CLS).
  const isVisible = mounted && !authLoading && open === true;

  // When the modal opens:
  //   1. Capture the currently focused element so we can restore it on close.
  //   2. Focus the close button so keyboard users land on a meaningful target.
  //   3. Mark #app-root inert + aria-hidden so background content is hidden
  //      from screen-reader virtual cursor and pointer interaction.
  useEffect(() => {
    if (!isVisible) return;

    // Capture previous focus before moving it.
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const appRoot = document.getElementById("app-root");
    if (appRoot) {
      appRoot.setAttribute("inert", "");
      appRoot.setAttribute("aria-hidden", "true");
    }

    return () => {
      // Clean up inert / aria-hidden when modal closes or unmounts.
      if (appRoot) {
        appRoot.removeAttribute("inert");
        appRoot.removeAttribute("aria-hidden");
      }
    };
  }, [isVisible]);

  // Lock background scroll while open and trap Escape to dismiss.
  useEffect(() => {
    if (!isVisible) return;

    const previousOverflow = document.body.style.overflow;
    // Guard desktop scroll: on mobile the body's Tailwind overflow-hidden
    // (md:overflow-visible) already clips; this inline lock is still needed
    // on desktop (md+) where the body reverts to overflow-visible (#1801).
    document.body.style.overflow = "hidden";

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
      }
      // Focus trap: keep Tab and Shift+Tab inside the dialog.
      if (e.key === "Tab") {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }
    window.addEventListener("keydown", onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
    // dismiss is defined below; listing it as a dep would cause a re-register
    // on every render. The effect depends only on `isVisible`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible]);

  function dismiss() {
    const settings = loadSettings();
    const onboarding = settings.onboarding ?? { ...DEFAULT_ONBOARDING };
    saveSettings({
      ...settings,
      onboarding: { ...onboarding, firstVisitOnboardingDismissed: true },
    });
    setOpen(false);

    // Return focus to where it was before the modal opened. Fall back to the
    // document body if nothing useful was captured (e.g. on page load).
    if (prevFocusRef.current && prevFocusRef.current !== document.body) {
      prevFocusRef.current.focus();
    }

    onDismiss?.();
  }

  // Do not render until we know the flag value and auth state (avoids a flash
  // on first paint and prevents the dialog shifting when guest-storage mounts)
  // or until the DOM is ready for createPortal.
  if (!isVisible) return null;

  const isGuest = user === null;

  // Render into document.body so the dialog sits outside #app-root and is not
  // made inert along with the rest of the page content.
  return createPortal(
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      aria-hidden="false"
    >
      {/* Dialog panel */}
      <dialog
        ref={dialogRef}
        open
        aria-modal="true"
        aria-labelledby="onboarding-modal-title"
        className="relative flex max-h-[90dvh] w-full max-w-md flex-col rounded-2xl bg-surface p-0 text-surface-fg shadow-xl focus:outline-none motion-safe:animate-card-rise"
      >
        {/* Hero: close button first in DOM so it receives initial focus. */}
        <div className="relative flex shrink-0 flex-col items-center gap-1 px-12 pt-4 text-center">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={dismiss}
            aria-label={t("closeAriaLabel")}
            className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-surface-muted transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg"
          >
            <span aria-hidden="true">&#x2715;</span>
          </button>
          <Image
            src={rawSpriteUrl(HERO_SPECIES_ID)}
            alt=""
            width={POKEDEX_FORM_SPRITE_SIZE}
            height={POKEDEX_FORM_SPRITE_SIZE}
            className="h-20 w-20 object-contain [@media(max-height:500px)]:hidden"
          />
          <h2
            id="onboarding-modal-title"
            className="text-lg font-semibold text-surface-fg"
          >
            {t("welcomeHeading")}
          </h2>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4">

          {/* Machine-translation notice - self-hides for en and when dismissed */}
          <MachineTranslationBanner inline />

          <p className="text-center text-sm text-surface-muted">{t("intro")}</p>

          {/* Three steps: see, reveal, grade */}
          <ol className="flex flex-col gap-3">
            <li className="flex items-center gap-3 text-sm font-medium">
              <StepNumber value={1} />
              {t("steps.see")}
            </li>
            <li className="flex items-center gap-3 text-sm font-medium">
              <StepNumber value={2} />
              {t("steps.reveal")}
            </li>
            <li className="flex gap-3 text-sm font-medium">
              <StepNumber value={3} />
              <div className="min-w-0 flex-1">
                <h3 className="leading-6">{t("howToGrade.heading")}</h3>
                <ul className="mt-2 grid grid-cols-2 gap-2">
                  {GRADE_ORDER.map((grade) => (
                    <li
                      key={grade}
                      className="flex items-start gap-2 rounded-2xl bg-surface-raised px-3 py-2 text-xs font-normal"
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1 size-2 shrink-0 rounded-full ${GRADE_CLASSES[grade].dot}`}
                      />
                      <span>
                        {t.rich(`howToGrade.${grade}`, {
                          term: (c) => <strong>{c}</strong>,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs font-normal text-surface-muted">
                  {t("howToGrade.honestGradeNote")}
                </p>
              </div>
            </li>
          </ol>

          {/* Optional audio */}
          <section
            aria-labelledby="modal-audio-heading"
            className="border-t border-zinc-200 pt-3 dark:border-zinc-700"
          >
            <h3 id="modal-audio-heading" className="text-xs font-semibold">
              {t("addingSound.heading")}
            </h3>
            <p className="mt-1 text-xs text-surface-muted">
              {t("addingSound.pronunciationNote")}
            </p>
            <Link
              href="/settings#audio-heading"
              prefetch={false}
              onClick={dismiss}
              className="inline-flex min-h-11 items-center text-xs font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg"
            >
              {t("addingSound.openAudioSettings")}
            </Link>
          </section>

          {/* Guest storage section - only for signed-out users */}
          {isGuest && (
            <section
              aria-labelledby="modal-storage-heading"
              className="rounded-xl bg-surface-raised px-4 py-3"
            >
              <h3 id="modal-storage-heading" className="mb-1 text-xs font-semibold">
                {t("guestStorage.heading")}
              </h3>
              <p className="text-xs text-surface-muted">
                {t("guestStorage.body")}
              </p>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 border-t border-zinc-200 px-5 py-3 dark:border-zinc-700">
          <button
            type="button"
            onClick={dismiss}
            className="min-h-11 w-full rounded-lg bg-theme-accent px-8 py-2 text-sm font-semibold text-theme-fg-on-primary transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2"
          >
            {t("getStarted")}
          </button>
        </div>
      </dialog>
    </div>,
    document.body,
  );
}
