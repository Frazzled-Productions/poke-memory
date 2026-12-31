/**
 * Pure derivation and localStorage sync for the lightweight profile status-bar
 * and due-badge caches driven by `ReviewSession` (#1484, #1489, #2343).
 *
 * Single source of truth used on Practice mount, grade, and undo so all three
 * transitions keep `KEY_MASTERED_COUNT_BY_LOCALE`, `KEY_DUE_COUNT_BY_LOCALE`,
 * and `KEY_HAS_HISTORY_BY_LOCALE` in lockstep with the card array.
 */

import type { AppLocale } from "@/i18n/locales";
import type { ReviewableCard } from "@/lib/review/session";
import { filterMastered } from "@/lib/pasture/arrivals";
import { writeMasteredCountForLocale } from "@/lib/profile/masteredCountCache";
import {
  writeDueCounts,
  writeHasHistory,
  type DueCountByLocale,
  type HasHistoryByLocale,
} from "@/lib/profile/dueCountCache";

export type ProfileSessionCaches = {
  masteredCount: number;
  dueCounts: DueCountByLocale;
  hasHistory: HasHistoryByLocale;
};

/**
 * Pure derivation of the active locale's mastered-species count plus per-locale
 * due-review counts and review-history flags from the full multi-locale card
 * array. `today` must be a UTC `YYYY-MM-DD` string matching `dueDate`/`lastReview`.
 */
export function deriveProfileSessionCaches(
  cards: readonly ReviewableCard[],
  activeLocale: AppLocale,
  today: string,
): ProfileSessionCaches {
  const masteredCount = filterMastered(
    cards as ReviewableCard[],
    false,
    activeLocale,
  ).length;

  const dueCounts: DueCountByLocale = {
    en: 0,
    ja: 0,
    "zh-Hans": 0,
    "zh-Hant": 0,
  };
  const hasHistory: HasHistoryByLocale = {
    en: false,
    ja: false,
    "zh-Hans": false,
    "zh-Hant": false,
  };

  for (const c of cards) {
    const loc = c.locale ?? "en";
    const s = c.state;
    if (s.lastReview !== null) {
      hasHistory[loc] = true;
    }
    if (
      s.lastReview !== null &&
      s.learningStep === null &&
      s.dueDate <= today &&
      s.lastReview !== today
    ) {
      dueCounts[loc] += 1;
    }
  }

  return { masteredCount, dueCounts, hasHistory };
}

/**
 * Recomputes and writes the status-bar and due-badge localStorage caches (each
 * dispatching a synthetic StorageEvent for same-tab subscribers). Pass
 * `writeMastered: false` when grading a non-name/non-reverse card whose grade
 * cannot change species-level mastery count.
 */
export function syncProfileSessionCaches(
  cards: readonly ReviewableCard[],
  activeLocale: AppLocale,
  today: string,
  options?: { writeMastered?: boolean },
): ProfileSessionCaches {
  const caches = deriveProfileSessionCaches(cards, activeLocale, today);
  if (options?.writeMastered !== false) {
    writeMasteredCountForLocale(activeLocale, caches.masteredCount);
  }
  writeDueCounts(caches.dueCounts);
  writeHasHistory(caches.hasHistory);
  return caches;
}
