"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  computeStreak,
  effectiveStreakDates,
  loadStreakData,
  STREAK_UPDATED_EVENT,
} from "@/lib/streak";
import { runStreakProtection } from "@/lib/streak/runProtection";
import { findPendingMilestone } from "@/lib/streak/milestones";
import { useStreakNavState } from "@/lib/streak/useStreakNavState";
import { todayString } from "@/lib/review/session";
import {
  loadSettings,
  saveSettings,
  SETTINGS_SAVED_EVENT,
} from "@/lib/settings/persistence";
import { useSuperuser } from "@/lib/superuser/SuperuserContext";
import { useProfileStatus } from "@/lib/profile/useProfileStatus";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import {
  StreakChip,
  TokenChip,
  MasteryChip,
} from "@/components/profile/StatusChips";
import { LanguageSwitcher } from "@/components/i18n/LanguageSwitcher";
import { MilestoneCelebration } from "@/components/streak/MilestoneCelebration";
import {
  ProtectionToast,
  type ProtectionToastKind,
} from "@/components/review/ProtectionToast";
import { mutedTextXs } from "@/lib/utils/class-names";

export function StreakBadge() {
  // Milestone signpost (days to next milestone) - surfaced here on Practice.
  // Uses the shared `nav.streakChip.*` copy.
  const tChip = useTranslations("nav.streakChip");
  // Group label for the mobile status-chip cluster.
  const tProfile = useTranslations("profileStatus");
  const { daysToNextMilestone } = useStreakNavState();
  // Streak / token / mastery chips, shown ONLY on mobile (md:hidden). On mobile
  // Practice the ProfileStatusBar band is hidden (no room on the tight one-
  // viewport layout), so the status chips surface inline here instead. On md+
  // the band carries them, so this cluster is hidden - no duplication. Same
  // shared StatusChips as the band, so the rendering can never diverge.
  const { tokenBalance, masteryCount, totalSpecies, masteryPercent } =
    useProfileStatus();
  const { languagesEnabled } = usePokemonLocaleContext();
  const [streak, setStreak] = useState<number | null>(null);
  const [pendingMilestone, setPendingMilestone] = useState<number | null>(null);
  const [pendingToken, setPendingToken] = useState<ProtectionToastKind | null>(
    null,
  );
  const { flags, setFlag } = useSuperuser();

  // Guard against re-showing the token toast on subsequent events within the
  // same page visit. `runStreakProtection` is idempotent, but the
  // STREAK_UPDATED_EVENT and SETTINGS_SAVED_EVENT can both fire multiple times
  // during a session (e.g. on a settings save), and the earn guard in
  // `applyProtectionStep` only prevents a *second earn on the same calendar
  // day* - it does not prevent repeated `earned=true` returns when the result
  // is read back from a stale-snapshot call path. A per-visit ref is the
  // simplest, safest guard.
  const hasShownTokenToastRef = useRef(false);

  // Recompute streak and milestone-to-fire whenever the underlying data
  // changes. Reads `loadSettings()` fresh inside the callback so a dismiss
  // (which writes `seenStreakMilestones`) is reflected on the next event.
  useEffect(() => {
    function refresh() {
      // Read the timezone before computing `today` so the protection pass and
      // streak computation both honour it - the streakDates
      // set is populated in the user's local tz (see ReviewSession), so a
      // UTC `today` would cause off-by-one boundary errors at high offsets.
      const today = todayString(new Date(), loadSettings().timezone ?? "UTC");
      // Run the streak-protection step before computing the streak so a token
      // spend (if any) bridges yesterday's gap. The step is idempotent across
      // same-day calls.
      const protectionResult = runStreakProtection(today);
      // Read after the step: it may just have saved the spend that keeps the
      // streak alive (#2351).
      const settings = loadSettings();
      const s = computeStreak(
        effectiveStreakDates(
          loadStreakData(),
          settings.streakProtection?.spendDates ?? [],
        ),
        today,
      );
      setStreak(s);
      const seen = settings.seenStreakMilestones;
      if (flags.forceNextStreakMilestone) {
        // QA cheat: fire the smallest un-seen milestone regardless of actual
        // streak. Picks from STREAK_MILESTONES via findPendingMilestone with
        // a very large effective streak so all milestones are "reached".
        setPendingMilestone(findPendingMilestone(Number.MAX_SAFE_INTEGER, seen));
      } else {
        setPendingMilestone(findPendingMilestone(s, seen));
      }

      // Fire a token toast when the protection step earned or spent a token,
      // but only once per page visit (the ref guard prevents re-fires from
      // subsequent event dispatches within the same visit).
      let realToastFired = false;
      if (!hasShownTokenToastRef.current && protectionResult != null) {
        const { earned, spent } = protectionResult;
        if (earned && spent) {
          setPendingToken("earned-and-spent");
          hasShownTokenToastRef.current = true;
          realToastFired = true;
        } else if (earned) {
          setPendingToken("earned");
          hasShownTokenToastRef.current = true;
          realToastFired = true;
        } else if (spent) {
          setPendingToken("spent");
          hasShownTokenToastRef.current = true;
          realToastFired = true;
        }
      }

      // QA cheat: force the "token earned" helper toast regardless of actual
      // token state, so the earn message is testable without a 30-day streak.
      // Only fires when no genuine earn/spend toast was produced this pass (so
      // it never masks a real "spent"/"earned-and-spent" event), and only once
      // per visit via the same ref guard as the real path, making the "exactly
      // once per toggle" invariant explicit. Self-clears on dismiss.
      if (
        flags.forceTokenToast &&
        !realToastFired &&
        !hasShownTokenToastRef.current
      ) {
        setPendingToken("earned");
        hasShownTokenToastRef.current = true;
      }
    }
    refresh();
    window.addEventListener(STREAK_UPDATED_EVENT, refresh);
    window.addEventListener(SETTINGS_SAVED_EVENT, refresh);
    return () => {
      window.removeEventListener(STREAK_UPDATED_EVENT, refresh);
      window.removeEventListener(SETTINGS_SAVED_EVENT, refresh);
    };
  }, [flags.forceNextStreakMilestone, flags.forceTokenToast]);

  const dismissMilestone = useCallback(() => {
    if (pendingMilestone === null) return;
    setPendingMilestone(null);
    if (flags.forceNextStreakMilestone) {
      // QA fire: do not persist the milestone as seen - the user hasn't
      // genuinely reached it. Just self-clear the flag so QA gets exactly
      // one forced fire per toggle.
      void setFlag("forceNextStreakMilestone", false);
      return;
    }
    const current = loadSettings();
    if (!current.seenStreakMilestones.includes(pendingMilestone)) {
      saveSettings({
        ...current,
        seenStreakMilestones: [
          ...current.seenStreakMilestones,
          pendingMilestone,
        ],
      });
    }
  }, [pendingMilestone, flags.forceNextStreakMilestone, setFlag]);

  const dismissToken = useCallback(() => {
    setPendingToken(null);
    if (flags.forceTokenToast) {
      // QA fire: self-clear so the forced toast shows exactly once per toggle.
      // Reset the ref so a subsequent forceTokenToast toggle produces a fresh fire.
      hasShownTokenToastRef.current = false;
      void setFlag("forceTokenToast", false);
    }
  }, [flags.forceTokenToast, setFlag]);

  // Reserve the mobile status-chip bar + optional milestone line height before
  // mount so the card area below does not shift downward once localStorage is
  // read (eliminating post-hydration CLS).
  if (streak === null) {
    return (
      <div aria-hidden="true">
        <div className="min-h-[44px] md:hidden" />
        <div className="mb-1 h-4 sm:mb-4" />
      </div>
    );
  }

  return (
    <>
      {/* Mobile-only status chips (streak · mastery · token). The band carries
          these on md+, so this cluster is md:hidden there to avoid duplication.
          Compact labels keep all three on one line at 402px. Guarded on
          non-null so they don't flash before useProfileStatus settles. */}
      <div
        role="group"
        aria-label={tProfile("barAriaLabel")}
        className="flex min-h-[44px] flex-wrap items-center justify-center gap-x-2 gap-y-0 md:hidden"
      >
        {/*
          Single-language users (languagesEnabled === false): original order
          streak · mastery · token. No divider.
          Multi-language users (languagesEnabled === true): streak · token |
          mastery · pill. Mirrors ProfileStatusBar so rendering never diverges.
        */}
        <StreakChip streak={streak} />
        {languagesEnabled ? (
          <>
            {tokenBalance !== null && <TokenChip tokenBalance={tokenBalance} />}
            {/* Hairline divider between global signals and per-language signals. */}
            <span
              aria-hidden="true"
              className="h-4 w-px self-center border-l border-zinc-300 dark:border-zinc-600"
            />
            {masteryCount !== null &&
              totalSpecies !== null &&
              masteryPercent !== null && (
                <MasteryChip
                  masteryCount={masteryCount}
                  totalSpecies={totalSpecies}
                  masteryPercent={masteryPercent}
                />
              )}
            {/* Learning-language switcher (Labs-gated inside the component) - 
                here too so it is reachable on mobile Practice where the bar
                is hidden. */}
            <LanguageSwitcher />
          </>
        ) : (
          <>
            {masteryCount !== null &&
              totalSpecies !== null &&
              masteryPercent !== null && (
                <MasteryChip
                  masteryCount={masteryCount}
                  totalSpecies={totalSpecies}
                  masteryPercent={masteryPercent}
                />
              )}
            {tokenBalance !== null && <TokenChip tokenBalance={tokenBalance} />}
          </>
        )}
      </div>
      <div className="mb-1 min-h-[1rem] sm:mb-4">
        {daysToNextMilestone !== null && (
          <p className={`text-center ${mutedTextXs}`}>
            {tChip("milestoneLabel", { count: daysToNextMilestone })}
          </p>
        )}
      </div>
      {pendingMilestone !== null && (
        <MilestoneCelebration
          key={pendingMilestone}
          milestone={pendingMilestone}
          onDismiss={dismissMilestone}
        />
      )}
      {pendingToken !== null && (
        <ProtectionToast
          key={pendingToken}
          kind={pendingToken}
          streakCount={streak}
          onDismiss={dismissToken}
        />
      )}
    </>
  );
}
