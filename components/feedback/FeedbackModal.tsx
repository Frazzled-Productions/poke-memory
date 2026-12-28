"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { colStackLg, dialogPanel } from "@/lib/utils/class-names";

/** Valid feedback categories as accepted by POST /api/feedback (#1621). */
type FeedbackCategory = "bug" | "feature" | "other";

/** User-selectable page paths. Empty string means "not specified" (stored as null). */
type FeedbackPage =
  | ""
  | "/"
  | "/pokedex"
  | "/pasture"
  | "/stats"
  | "/journey"
  | "/settings"
  | "other";

const MESSAGE_MAX_LENGTH = 2000;

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * FeedbackModal (#1622)
 *
 * A <dialog>-based modal that lets both guest and authenticated users send
 * bug reports and feature requests via POST /api/feedback.
 *
 * - Category selector (required): Bug report / Feature request / Other
 * - Message textarea: max 2000 chars with live character counter
 * - Submit button with in-flight loading state
 * - Success state: confirmation message replaces the form
 * - Error state: inline message with retry prompt (modal stays open)
 * - Captures window.location.pathname automatically as `page`
 * - Passes NEXT_PUBLIC_APP_VERSION as `appVersion`
 * - Cmd/Ctrl+Enter submits the form from the textarea
 * - Inline privacy notice per Children's Code Standard 3 and GDPR
 */
export function FeedbackModal({ open, onClose }: Props) {
  const t = useTranslations("settings.feedback");
  const dialogRef = useRef<HTMLDialogElement>(null);
  // True when the current pointer press began on the backdrop, so a text
  // selection dragged out of the panel does not close it.
  const pressedBackdropRef = useRef(false);
  const [category, setCategory] = useState<FeedbackCategory | "">("");
  const [selectedPage, setSelectedPage] = useState<FeedbackPage>("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      dialog.showModal();
    } else {
      dialog.close();
    }
  }, [open]);

  // Reset form state whenever the modal closes so it's clean on next open.
  useEffect(() => {
    if (!open) {
      setCategory("");
      setSelectedPage("");
      setMessage("");
      setSubmitting(false);
      setSubmitted(false);
      setError(null);
    }
  }, [open]);

  // Close on backdrop Escape key (native <dialog> cancel event).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleCancel(e: Event) {
      e.preventDefault();
      onClose();
    }
    dialog.addEventListener("cancel", handleCancel);
    return () => dialog.removeEventListener("cancel", handleCancel);
  }, [onClose]);

  const handleSubmit = useCallback(async () => {
    if (category === "" || message.trim().length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    // Use the user-stated page if provided; omit otherwise (null in DB, "(not provided)" in the bug-report email).
    const pageValue = selectedPage !== "" ? selectedPage : null;
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          message: message.slice(0, MESSAGE_MAX_LENGTH),
          page: pageValue,
          appVersion: process.env.NEXT_PUBLIC_APP_VERSION,
        }),
      });
      if (res.ok) {
        setSubmitted(true);
      } else {
        setError(t("errorMessage"));
        setSubmitting(false);
      }
    } catch {
      setError(t("errorMessage"));
      setSubmitting(false);
    }
  }, [category, message, selectedPage, submitting, t]);

  // Cmd/Ctrl+Enter submits from within the textarea.
  function handleTextareaKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void handleSubmit();
    }
  }

  // A click on ::backdrop targets the <dialog> itself, as does one on its own
  // padding, so compare the pointer position with the panel rectangle.
  function isOnBackdrop(e: React.MouseEvent<HTMLDialogElement>) {
    if (e.target !== e.currentTarget) return false;
    const rect = e.currentTarget.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  }

  const charCount = message.length;
  const overLimit = charCount > MESSAGE_MAX_LENGTH;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="feedback-dialog-title"
      onPointerDown={(e) => {
        pressedBackdropRef.current = isOnBackdrop(e);
      }}
      onClick={(e) => {
        if (pressedBackdropRef.current && isOnBackdrop(e) && !submitting) {
          onClose();
        }
        pressedBackdropRef.current = false;
      }}
      className={`${dialogPanel} w-full max-w-lg`}
    >
      {submitted ? (
        /* ── Success state ───────────────────────────────────────────────── */
        <div className={colStackLg}>
          <h2
            id="feedback-dialog-title"
            className="text-lg font-semibold text-surface-fg"
          >
            {t("successHeading")}
          </h2>
          <p className="text-sm text-surface-fg">{t("successBody")}</p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg bg-surface-fg px-5 py-2 text-sm font-semibold text-surface transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2"
            >
              {t("close")}
            </button>
          </div>
        </div>
      ) : (
        /* ── Form state ──────────────────────────────────────────────────── */
        <div className={colStackLg}>
          <h2
            id="feedback-dialog-title"
            className="text-lg font-semibold text-surface-fg"
          >
            {t("dialogTitle")}
          </h2>

          {/* Category selector */}
          <div>
            <label
              htmlFor="feedback-category"
              className="block text-sm font-medium text-surface-fg"
            >
              {t("categoryLabel")}
            </label>
            <select
              id="feedback-category"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as FeedbackCategory | "")
              }
              disabled={submitting}
              required
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-surface-raised px-3 py-2 text-base text-surface-fg sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2 disabled:opacity-50 dark:border-zinc-700"
            >
              <option value="" disabled>
                --
              </option>
              <option value="bug">{t("categoryBug")}</option>
              <option value="feature">{t("categoryFeature")}</option>
              <option value="other">{t("categoryOther")}</option>
            </select>
          </div>

          {/* Page selector (optional, #1847) */}
          <div>
            <label
              htmlFor="feedback-page"
              className="block text-sm font-medium text-surface-fg"
            >
              {t("pageLabel")}
            </label>
            <select
              id="feedback-page"
              value={selectedPage}
              onChange={(e) => setSelectedPage(e.target.value as FeedbackPage)}
              disabled={submitting}
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-surface-raised px-3 py-2 text-base text-surface-fg sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2 disabled:opacity-50 dark:border-zinc-700"
            >
              <option value="">{t("pageOptionDefault")}</option>
              <option value="/">{t("pageOptionPractice")}</option>
              <option value="/pokedex">{t("pageOptionPokedex")}</option>
              <option value="/pasture">{t("pageOptionPasture")}</option>
              <option value="/stats">{t("pageOptionStats")}</option>
              <option value="/journey">{t("pageOptionJourney")}</option>
              <option value="/settings">{t("pageOptionSettings")}</option>
              <option value="other">{t("pageOptionOther")}</option>
            </select>
          </div>

          {/* Message textarea */}
          <div>
            <label
              htmlFor="feedback-message"
              className="block text-sm font-medium text-surface-fg"
            >
              {t("messageLabel")}
            </label>
            <textarea
              id="feedback-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              disabled={submitting}
              placeholder={t("messagePlaceholder")}
              rows={5}
              maxLength={MESSAGE_MAX_LENGTH}
              className="mt-2 w-full resize-y rounded-lg border border-zinc-300 bg-surface-raised px-3 py-2 text-base text-surface-fg placeholder:text-surface-muted sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2 disabled:opacity-50 dark:border-zinc-700"
            />
            {/* Character counter */}
            <p
              className={`mt-1 text-right ${overLimit ? "text-xs font-medium text-red-600 dark:text-red-400" : "text-xs text-surface-muted"}`}
            >
              {t("characterCount", { count: charCount, max: MESSAGE_MAX_LENGTH })}
            </p>
          </div>

          {/* Privacy notice (mandatory per Children's Code Standard 3 / GDPR) */}
          <p
            className={`rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200`}
            role="note"
          >
            {t("privacyNotice")}
          </p>

          {/* Inline error */}
          {error !== null && (
            <p
              role="alert"
              className="text-sm font-medium text-red-600 dark:text-red-400"
            >
              {error}
            </p>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-surface-fg transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2 disabled:opacity-50 dark:border-zinc-700"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={category === "" || message.trim().length === 0 || overLimit || submitting}
              className="min-h-[44px] rounded-lg bg-surface-fg px-5 py-2 text-sm font-semibold text-surface transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-fg focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? t("submitting") : t("submit")}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
