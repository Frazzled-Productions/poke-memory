"use client";

/**
 * ProfileStatusBar - a slim, read-only status band rendered in `app/layout.tsx`
 * directly below `<Nav>`, showing streak, protection-token balance, and mastery
 * at a glance on every route.
 *
 * Responsive behaviour:
 *   - Desktop (md+): visible on ALL routes including Practice.
 *   - Mobile (<md): hidden on the Practice route (/) because `StreakBadge` on
 *     that page already carries streak/token/milestone inline and screen space
 *     is tight (#1086/#1087). Visible on all other mobile routes.
 *
 * De-dup: the token pip has been removed from `StreakBadge` (Practice) and the
 * streak line has been removed from `StreakProtectionCard` (Stats) - the bar
 * carries those signals on all non-Practice surfaces (and on Practice desktop).
 * The milestone countdown on Practice and the full protection card on Stats are
 * kept intact.
 *
 * Read-only: no cloud writes. The sync write-guard is not engaged.
 * Future interactive controls must accept the standard `superuserPaused` prop.
 *
 * Owner: ui-coder. Part 2/3 of the profile status bar (#1490).
 */

import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useProfileStatus } from "@/lib/profile/useProfileStatus";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import {
  StreakChip,
  TokenChip,
  MasteryChip,
} from "@/components/profile/StatusChips";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum height of the bar in CSS - kept as a named constant so the skeleton
 *  and the populated bar reserve the same initial height while allowing chips
 *  to wrap cleanly under AX5 large-text scaling. */
const BAR_HEIGHT_CLASS = "min-h-9";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ProfileStatusBar() {
  const t = useTranslations("profileStatus");
  const pathname = usePathname();
  const { streak, tokenBalance, masteryCount, totalSpecies, masteryPercent } =
    useProfileStatus();
  const { languagesEnabled } = usePokemonLocaleContext();

  // Mobile-only Practice hide: on small viewports the Practice page (/) already
  // carries streak/token in the inline StreakBadge. Desktop always shows the bar.
  const isPracticePage = pathname === "/";

  // Pre-mount guard: all profileStatus values are null until after the first
  // client render (see useProfileStatus). Render a fixed-height skeleton so the
  // layout height is reserved and there is no shift when the bar populates.
  if (
    streak === null ||
    tokenBalance === null ||
    masteryCount === null ||
    totalSpecies === null ||
    masteryPercent === null
  ) {
    return (
      <div
        aria-hidden="true"
        className={`${BAR_HEIGHT_CLASS} min-h-[44px] w-full bg-background ${isPracticePage ? "hidden md:block" : ""}`}
      />
    );
  }

  const barAriaLabel = t("barAriaLabel");

  return (
    // A named landmark region, NOT a live region: the bar loads once and is
    // passive, so it should be navigable by assistive tech but never announced
    // on navigation (role="status" would imply aria-live="polite"). #1490.
    <div
      role="region"
      aria-label={barAriaLabel}
      // Mobile Practice: hide. Desktop: always visible.
      className={`w-full bg-background ${isPracticePage ? "hidden md:block" : ""}`}
    >
      <div
        className={`mx-auto flex ${BAR_HEIGHT_CLASS} min-h-[44px] max-w-5xl flex-wrap items-center justify-center gap-x-2 gap-y-0 px-4`}
      >
        {/*
          Single-language users (languagesEnabled === false): original order,
          byte-for-byte unchanged - streak · mastery · token. No divider.
          Multi-language users (languagesEnabled === true): streak · token |
          mastery · pill. The hairline divider separates global signals from
          per-language signals.
        */}
        <StreakChip streak={streak} />
        {languagesEnabled ? (
          <>
            <TokenChip tokenBalance={tokenBalance} />
            <span
              aria-hidden="true"
              className="h-4 w-px self-center border-l border-zinc-300 dark:border-zinc-600"
            />
            <MasteryChip
              masteryCount={masteryCount}
              totalSpecies={totalSpecies}
              masteryPercent={masteryPercent}
            />
            {/* Learning-language switcher - renders only when the languages Labs
                flag is on (gated inside the component). Interactive pill, distinct
                from the passive status chips. */}
            <LanguageSwitcher />
          </>
        ) : (
          <>
            <MasteryChip
              masteryCount={masteryCount}
              totalSpecies={totalSpecies}
              masteryPercent={masteryPercent}
            />
            <TokenChip tokenBalance={tokenBalance} />
          </>
        )}
      </div>
    </div>
  );
}
