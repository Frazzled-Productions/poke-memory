"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { QueueCounterRow } from "@/components/review/QueueCounterRow";
import { FloatingOverlay } from "@/components/ui/FloatingOverlay";

// ---------------------------------------------------------------------------
// Flashcard surface - shared by every card component
// ---------------------------------------------------------------------------

/** Raised surface for the active flashcard. The width is explicit so the card
 *  does not change size when the answer appears. */
export const FLASHCARD_SHELL =
  "w-[min(32rem,calc(100vw-2rem))] max-w-full rounded-2xl border border-[var(--theme-secondary)]/50 bg-surface p-3 text-surface-fg shadow-sm ring-1 ring-inset ring-white/40 md:p-5 dark:ring-white/5";

/** Large prompt sprite. Capped in px as well as responsive height so iPhone SE
 *  never clips the card shell and AX5 dynamic type (32px root font) does not
 *  double the sprite height off screen. */
export const PROMPT_SPRITE_CLASS =
  "aspect-square min-h-[96px] min-w-[96px] h-[min(8.5rem,21dvh)] w-[min(8.5rem,21dvh)] max-h-[144px] max-w-[144px] object-contain md:h-48 md:w-48 md:max-h-[192px] md:max-w-[192px] md:[@media(min-height:820px)]:h-80 md:[@media(min-height:820px)]:w-80 md:[@media(min-height:820px)]:max-h-[320px] md:[@media(min-height:820px)]:max-w-[320px]";

/** In-card fact label, on the surface text pair. */
export const CARD_FACT_LABEL =
  "text-xs font-semibold uppercase tracking-widest text-surface-muted";

/** Decorative mascot-tinted glow behind a card's sprite(s). */
export function CardSpotlight({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        data-testid="card-spotlight"
        className="pointer-events-none absolute -inset-3 bg-[radial-gradient(circle,color-mix(in_srgb,var(--theme-primary)_18%,transparent)_0%,transparent_70%)]"
      />
      <div className="relative">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Keyboard and hold-timer helpers for the card components
// ---------------------------------------------------------------------------

/**
 * Card-level keyboard shortcuts. Listens on `document`, so `claimKey` stops an
 * event before ReviewSession's `window` listener sees it. Ignores modified
 * keys, text fields and open dialogs.
 */
export function useCardShortcuts(onKey: (e: KeyboardEvent) => void) {
  const handlerRef = useRef(onKey);
  useEffect(() => {
    handlerRef.current = onKey;
  });
  useEffect(() => {
    function listener(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.matches("input, textarea, select") || el?.isContentEditable) return;
      // The closed nav drawer stays in the DOM with aria-hidden, and a closed
      // native <dialog> may carry aria-modal, so neither counts as open.
      if (
        document.querySelector(
          'dialog[open], [role="dialog"]:not(dialog):not([aria-hidden="true"]), [aria-modal="true"]:not(dialog):not([aria-hidden="true"])',
        )
      ) {
        return;
      }
      handlerRef.current(e);
    }
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}

/** Take the key: no default action and no further listeners. */
export function claimKey(e: KeyboardEvent) {
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Shortcut handling shared by the option and typed-entry cards. Space and Enter
 * on a focused control stay native; otherwise they, and the grade digits, are
 * swallowed so they cannot reveal or grade behind the card.
 */
export function handleCardKey(
  e: KeyboardEvent,
  { onDigit, onEnter }: { onDigit?: (index: number) => void; onEnter?: () => void },
) {
  if (e.key === "Enter" || e.key === " ") {
    if (e.target instanceof Element && e.target.closest("button, a[href]")) {
      e.stopPropagation();
      return;
    }
    claimKey(e);
    if (e.key === "Enter" && !e.repeat) onEnter?.();
  } else if (/^[1-5]$/.test(e.key)) {
    claimKey(e);
    if (e.key !== "5" && !e.repeat) onDigit?.(Number(e.key) - 1);
  }
}

/**
 * A feedback hold that can be skipped. On unmount a pending hold is flushed,
 * not dropped, so leaving Practice mid-hold still records the answer (the old
 * bare setTimeout fired after unmount too).
 */
export function useFeedbackHold(ms: number) {
  const pendingRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  function flush() {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    const done = pendingRef.current;
    pendingRef.current = null;
    done?.();
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flush();
    };
  }, []);

  function start(done: () => void) {
    if (!mountedRef.current) return;
    pendingRef.current = done;
    timerRef.current = setTimeout(flush, ms);
  }

  return { start, flush };
}

// ---------------------------------------------------------------------------
// Undo button - extracted so each variant branch does not repeat the JSX
// ---------------------------------------------------------------------------

interface UndoButtonProps {
  onClick: () => void;
  /** Extra classes on the root element (e.g. "flex-none" for the flex variants). */
  className?: string;
}

export function UndoButton({ onClick, className = "" }: UndoButtonProps) {
  const t = useTranslations("practice");
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${className} min-h-11 min-w-11 mb-3 sm:mb-0 rounded-lg border border-zinc-300 px-4 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900`}
      aria-label={t("undoLastGradeAriaLabel")}
    >
      {t("undoLastGrade")}
    </button>
  );
}

// ---------------------------------------------------------------------------
// ReviewCardLayout
// ---------------------------------------------------------------------------

export interface ReviewCardLayoutProps {
  /**
   * Outer layout variant.
   *
   * - "flip" - name / evolution / reverse-evolution / cry cards.
   *                Full-height flex column, gap-2 sm:gap-8, card region uses
   *                `overflow-hidden`.
   * - "reverse" - SpritePicker (multiple-choice). Same full-height flex column
   *                but gap-2 sm:gap-4. Card region also uses `overflow-hidden`;
   *                SpritePicker scales its grid to fit the available height
   *                rather than scrolling (#1839 followup).
   * - "countdown" - No card; just queue counter + undo + countdown content.
   *                  Plain centred column, gap-6, no flex-1.
   */
  variant: "flip" | "reverse" | "countdown";

  /**
   * Top-of-card chrome: SpritePreloader and ScopeControl. Omitted by the
   * countdown branch, which has no active card.
   */
  topChrome?: ReactNode;

  /**
   * Transient alerts, banners, and discovery nudges rendered in the shared
   * non-squashing top floating overlay so they never shift or compress the
   * flashcard or controls.
   */
  floatingNotices?: ReactNode;

  /**
   * QueueStateBadge for the current card. Omitted by the countdown branch.
   */
  queueStateBadge?: ReactNode;

  /**
   * The primary card or countdown content. For flip/reverse variants this
   * receives the card body (PokemonCard, EvolutionCard, SpritePicker, or the
   * cry play button). For the countdown variant this receives CountdownScreen.
   */
  cardRegion: ReactNode;

  /**
   * Content to render between the card region and the controls slot.
   * Used by the reverse branch to position the audio onboarding hint
   * outside the `overflow-y-auto` card region but before the bottom chrome.
   */
  belowCard?: ReactNode;

  /**
   * Reveal / grade controls rendered below the card region. Omitted by the
   * countdown branch (no interaction needed there) and by the reverse branch
   * (SpritePicker handles its own grading inline).
   */
  controls?: ReactNode;

  /**
   * Keyboard shortcuts overlay (KeyboardShortcutsOverlay). Rendered outside
   * the revealed/unrevealed conditional so pressing `?` works at any point.
   * Omitted by the countdown branch.
   */
  keyboardShortcutsOverlay?: ReactNode;

  /**
   * True when this card is mid-learning-step but falls outside the active
   * practice scope. Renders the OutOfScopeHint caption.
   */
  showOutOfScopeHint: boolean;

  /** New / learning / review queue counts for QueueCounterRow. */
  queueCounts: { newCount: number; learningCount: number; reviewCount: number };

  /** Non-null when a grade has been committed and undo is available. */
  hasUndoSnapshot: boolean;
  onUndo: () => void;

  /**
   * Bottom stats panel. Each variant is responsible for wrapping its content
   * with the correct `hidden sm:*` visibility class, since the display value
   * differs (cry: `sm:block`; reverse/default: `sm:flex sm:flex-col`).
   * Pass `null` or omit to render nothing (countdown has no stats).
   */
  statsPanel?: ReactNode;

  /** BadgeToast slot rendered at the end of the tree. */
  badgeToastSlot?: ReactNode;
}

// Subtle caption shown when a card is mid-learning-step but falls outside
// the active practice scope. Scheduling continues so FSRS state is not
// corrupted; this hint explains the visible-but-out-of-scope card.
function OutOfScopeHint() {
  const t = useTranslations("practice");
  return (
    <p className="text-xs text-zinc-400 dark:text-zinc-500 text-center italic">
      {t("outOfScopeHint")}
    </p>
  );
}

export function ReviewCardLayout({
  variant,
  topChrome,
  floatingNotices,
  queueStateBadge,
  cardRegion,
  belowCard,
  controls,
  keyboardShortcutsOverlay,
  showOutOfScopeHint,
  queueCounts,
  hasUndoSnapshot,
  onUndo,
  statsPanel,
  badgeToastSlot,
}: ReviewCardLayoutProps) {
  const { newCount, learningCount, reviewCount } = queueCounts;

  // Countdown has a simpler, non-stretching layout. Render alert notices
  // in-flow above the queue counter and countdown timer so the banner reserves
  // vertical space instead of obscuring the timer across mobile, large text,
  // and desktop viewports (#2346).
  if (variant === "countdown") {
    return (
      <div className="flex flex-col flex-1 min-h-0 w-full items-center gap-6 overflow-y-auto pb-4">
        {floatingNotices !== undefined && floatingNotices !== null && (
          <div className="flex-none flex w-full flex-col items-center gap-2">
            {floatingNotices}
          </div>
        )}
        <QueueCounterRow
          newCount={newCount}
          learningCount={learningCount}
          reviewCount={reviewCount}
        />
        {hasUndoSnapshot && <UndoButton onClick={onUndo} />}
        {cardRegion}
      </div>
    );
  }

  // Outer gap differs between flip and reverse variants.
  // md: (not sm:) so landscape phones (640-767 px wide, ~375 px tall) keep the
  // compact mobile spacing; the body is still a fixed-height shell there.
  const outerGap = variant === "reverse" ? "gap-[8px] md:gap-4" : "gap-[8px] md:gap-8";

  // Allow vertical scrolling inside the card region if a card exceeds the
  // available height (e.g. AX5 32px root font or long flavour text) while
  // keeping normal viewports centred without scrolling or clipping.
  const cardRegionClass =
    variant === "reverse"
      ? "flex flex-1 min-h-0 w-full items-stretch justify-center overflow-x-hidden overflow-y-auto [@media(max-height:500px)]:min-h-48"
      : "flex flex-1 min-h-0 w-full items-start justify-center overflow-x-hidden overflow-y-auto [@media(max-height:500px)]:min-h-48";

  return (
    /* Height-filling flex column - grade buttons stay on screen without
       scrolling on mobile (#1087). flex-1 min-h-0 propagates from the page
       height chain. */
    <div
      className={`flex flex-col flex-1 min-h-0 w-full items-center ${outerGap}`}
    >
      {/* Floating notices: banners and nudges float cleanly above content with
          zero layout shift or card squashing. */}
      {floatingNotices !== undefined && floatingNotices !== null && (
        <FloatingOverlay position="top">{floatingNotices}</FloatingOverlay>
      )}

      {/* SpritePreloader, ScopeControl: flex-none so they do not
          consume the stretch height. */}
      {topChrome !== undefined && (
        <div className="flex-none w-full">{topChrome}</div>
      )}

      {/* QueueStateBadge */}
      {queueStateBadge !== undefined && (
        <div className="flex-none">{queueStateBadge}</div>
      )}

      {/* Card region: flex-1 min-h-0 absorbs leftover height; flip cards use
          my-auto so they stay vertically centred when they fit and scroll from
          top without clipping when taller (AX5 / long text). */}
      <div
        data-card-region
        className={cardRegionClass}
      >
        {variant === "reverse" ? (
          cardRegion
        ) : (
          <div className="my-auto flex w-full justify-center">{cardRegion}</div>
        )}
      </div>

      {/* Content between card region and controls (e.g. audio hint for
          reverse cards, which sits outside the overflow-y-auto card region). */}
      {belowCard !== undefined && belowCard}

      {/* Grade / reveal controls */}
      {controls !== undefined && (
        <div className="flex-none w-full flex flex-col items-center gap-2">
          {controls}
        </div>
      )}

      {/* Keyboard shortcuts overlay - rendered outside the
          revealed/unrevealed conditional so pressing `?` works at any
          point in the review cycle. */}
      {keyboardShortcutsOverlay}

      {/* Out-of-scope hint */}
      {showOutOfScopeHint && (
        <div className="flex-none">
          <OutOfScopeHint />
        </div>
      )}

      {/* Queue counters */}
      <div className="flex-none">
        <QueueCounterRow
          newCount={newCount}
          learningCount={learningCount}
          reviewCount={reviewCount}
        />
      </div>

      {/* Undo button */}
      {hasUndoSnapshot && (
        <UndoButton className="flex-none" onClick={onUndo} />
      )}

      {/* Session stats: hidden on mobile to keep grade buttons in view
          (#1087). Each variant supplies a pre-wrapped element that carries
          the correct `hidden sm:*` class for its display model. */}
      {/* The md: wrapper also hides it on landscape phones (640-767 px),
          where the variants' own `sm:` reveal would push the grade buttons
          under the tab bar. `md:contents` leaves the panel's own display
          model untouched from md up. */}
      {statsPanel !== undefined && statsPanel !== null && (
        <div className="hidden md:contents">{statsPanel}</div>
      )}

      {/* Badge toast */}
      {badgeToastSlot}
    </div>
  );
}
