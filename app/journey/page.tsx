"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useMemo } from "react";
import { useTranslations, useFormatter } from "next-intl";
import { useCountUp } from "@/lib/stats/useCountUp";
import { buildSession, hydrateSession, todayString, DEFAULT_LIMITS } from "@/lib/review/session";
import { loadSession, saveSession, STORAGE_KEY as SESSION_STORAGE_KEY } from "@/lib/review/persistence";
import { useSeed } from "@/lib/pokemon/SeedContext";
import type { MasterySnapshot } from "@/lib/stats/dashboard-snapshot";
import { useDashboardSnapshot, useProvideDashboardSnapshotInput } from "@/components/stats/DashboardSnapshotContext";
import { EMPTY_SCOPE, type EligibilitySettings } from "@/lib/review/scope";
import { loadSettings, SETTINGS_SAVED_EVENT } from "@/lib/settings/persistence";
import { BADGE_CATALOG, type BadgeDefinition } from "@/lib/badges/catalog";
import { awardNewBadges } from "@/lib/badges/award";
import { masteredSpeciesIds } from "@/lib/badges/derive";
import { computeStreak, effectiveStreakDates, loadStreakData } from "@/lib/streak";
import { loadGradeLog } from "@/lib/gradelog/persistence";
import { buildCollectionTimeline, type CollectionTimeline } from "@/lib/timeline/reconstruct";
import { CollectionTimeline as CollectionTimelineWidget } from "@/components/journey/CollectionTimeline";
import { EvolutionWall } from "@/components/journey/EvolutionWall";
import { MilestoneShareButton } from "@/components/journey/MilestoneShareButton";
import { deriveEvolutionFamilies, type EvolutionFamily } from "@/lib/evolution/chains";
import type { ReviewableCard } from "@/lib/review/session";
import { TrainerCard } from "@/components/stats/TrainerCard";
import { usePartner } from "@/components/favourite/usePartner";
import { BadgeGallery } from "@/components/badges/BadgeGallery";
import { TypeBreakdown } from "@/components/stats/TypeBreakdown";
import { RecordsCard } from "@/components/stats/RecordsCard";
import { computeRecords, type Records } from "@/lib/stats/records";
import { useAuth } from "@/lib/auth/AuthContext";
import { useLocalStorageKey } from "@/lib/hooks/useLocalStorageKey";
import { useSuperuser } from "@/lib/superuser/SuperuserContext";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import { pullSession, applyCloudAuthoritative } from "@/lib/sync/cloud";
import { loadSyncStatus } from "@/lib/sync/persistence";
import { seedOptsFromSettings } from "@/lib/review/seedOpts";
import { detectTopMilestone } from "@/lib/journey/milestones";
import { deriveCloseToMastery, type CloseToMasteryEntry } from "@/lib/journey/closeToMastery";
import {
  createJourneyReloadState,
  isJourneySettingsStorageKey,
  reduceJourneyReloadState,
  resolveJourneyLocale,
  type JourneyReloadAction,
  type JourneyReloadState,
} from "@/lib/journey/settingsReload";
import { CloseToMastery } from "@/components/journey/CloseToMastery";
import { LanguageBreakdown } from "@/components/journey/LanguageBreakdown";
import { OnboardingHint } from "@/components/onboarding/OnboardingHint";
import { GuestSignUpNudge } from "@/components/onboarding/GuestSignUpNudge";
import Link from "next/link";
import { cn } from "@/lib/utils/cn";
import { cardPanel, cardPanelPadded, mutedText, pageTitle, sectionHeading, sectionHeadingLg, sectionLabel } from "@/lib/utils/class-names";
import { PageShell } from "@/components/ui/PageShell";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { MeterBar } from "@/components/ui/MeterBar";
import type { AppLocale } from "@/i18n/locales";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

// ---------------------------------------------------------------------------
// useReducedMotion
// ---------------------------------------------------------------------------

function canMatchMedia(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function";
}

function subscribeToMotionQuery(cb: () => void): () => void {
  if (!canMatchMedia()) return () => undefined;
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotionQuery,
    () => (canMatchMedia() ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false),
    () => false,
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function SkeletonBlock({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800 ${className}`}
    />
  );
}

function LoadingSkeleton({ ariaLabel }: { ariaLabel: string }) {
  return (
    <div
      className="flex flex-col gap-8"
      aria-busy="true"
      aria-label={ariaLabel}
    >
      <SkeletonBlock className="h-20 w-full" />
      {/* Timeline skeleton */}
      <SkeletonBlock className="h-40 w-full" />
      {/* Evolution wall skeleton */}
      <SkeletonBlock className="h-28 w-full" />
      <SkeletonBlock className="h-12 w-full" />
      <div className="grid grid-cols-2 gap-4">
        <SkeletonBlock className="h-20" />
        <SkeletonBlock className="h-20" />
      </div>
      <SkeletonBlock className="h-32 w-full" />
      <SkeletonBlock className="h-48 w-full" />
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  const format = useFormatter();
  const animated = useCountUp(value);
  return (
    <div className={cardPanelPadded}>
      <p
        className={`text-2xl font-bold tabular-nums ${accent ?? "text-foreground"}`}
        aria-label={`${format.number(value)} ${label}`}
      >
        {format.number(animated)}
      </p>
      <p className={cn("mt-0.5", mutedText)}>{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RadialRing
// ---------------------------------------------------------------------------

const RING_R = 28;
const RING_STROKE = 7;

function RadialRing({
  pct: fillPct,
  colour,
  label,
  size = 72,
}: {
  pct: number;
  colour: string;
  label: string;
  size?: number;
}) {
  const reducedMotion = useReducedMotion();
  const cx = size / 2;
  const cy = size / 2;
  const r = (size / 72) * RING_R;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.min(100, Math.max(0, fillPct));
  const dash = (clamped / 100) * circumference;
  const gap = circumference - dash;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      aria-label={label}
      role="img"
    >
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        strokeWidth={RING_STROKE}
        className="stroke-zinc-200 dark:stroke-zinc-700"
      />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={colour}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={`${dash.toFixed(2)} ${gap.toFixed(2)}`}
        transform={`rotate(-90 ${cx} ${cy})`}
        style={
          reducedMotion
            ? undefined
            : { transition: "stroke-dasharray 0.6s cubic-bezier(0.22, 1, 0.36, 1)" }
        }
      />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// MasteryRings
// ---------------------------------------------------------------------------

function MasteryRings({ stats }: { stats: MasterySnapshot }) {
  const t = useTranslations("journey");
  const format = useFormatter();
  const { totalCards, locked, learning, mastered } = stats;
  const masteredPct = pct(mastered, totalCards);
  const learningPct = pct(learning, totalCards);
  const lockedPct = Math.max(0, 100 - masteredPct - learningPct);

  const masteredAnimated = useCountUp(mastered);
  const learningAnimated = useCountUp(learning);
  const lockedAnimated = useCountUp(locked);

  const rings = [
    {
      key: "locked",
      label: t("masteryLocked"),
      count: lockedAnimated,
      rawCount: locked,
      pct: lockedPct,
      colour: "#a1a1aa",
      dotClass: "bg-zinc-400",
    },
    {
      key: "learning",
      label: t("masteryLearning"),
      count: learningAnimated,
      rawCount: learning,
      pct: learningPct,
      colour: "#fbbf24",
      dotClass: "bg-amber-400",
    },
    {
      key: "mastered",
      label: t("masteryMastered"),
      count: masteredAnimated,
      rawCount: mastered,
      pct: masteredPct,
      colour: "#10b981",
      dotClass: "bg-emerald-500",
    },
  ] as const;

  return (
    <section aria-labelledby="mastery-heading">
      <SectionHeading level={3} id="mastery-heading" className="mb-4">
        {t("masteryDistribution")}
      </SectionHeading>

      <div
        className="grid grid-cols-[repeat(auto-fit,minmax(min(6.5rem,100%),1fr))] gap-3"
        role="img"
        aria-label={`${t("masteryDistribution")}: ${mastered} ${t("masteryMastered")}, ${learning} ${t("masteryLearning")}, ${locked} ${t("masteryLocked")}`}
      >
        {rings.map(({ key, label, count, rawCount, pct: ringPct, colour, dotClass }) => (
          <div
            key={key}
            className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-zinc-200 bg-background px-3 py-4 dark:border-zinc-800"
            aria-hidden="true"
          >
            <RadialRing
              pct={ringPct}
              colour={colour}
              label={`${label}: ${rawCount} (${ringPct}%)`}
              size={72}
            />
            <div className="text-center">
              <div className="mb-0.5 flex items-center justify-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                <span className={sectionLabel}>
                  {label}
                </span>
              </div>
              <p className="text-xl font-bold tabular-nums text-foreground">
                {format.number(count)}
              </p>
              <p className="text-xs text-zinc-400 dark:text-zinc-500">{ringPct}%</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// IntroducedRing
// ---------------------------------------------------------------------------

function IntroducedRing({ stats }: { stats: MasterySnapshot }) {
  const t = useTranslations("journey");
  const format = useFormatter();
  const { introduced, totalCards } = stats;
  const introPct = pct(introduced, totalCards);
  const introducedAnimated = useCountUp(introduced);

  return (
    <section aria-labelledby="introduced-heading">
      <SectionHeading level={3} id="introduced-heading" className="mb-3">
        {t("introduced")}
      </SectionHeading>
      <div className={cn("flex items-center gap-5", cardPanel)}>
        <div className="shrink-0" aria-hidden="true">
          <RadialRing
            pct={introPct}
            colour="#3b82f6"
            label={`${introduced} of ${totalCards} Pokémon introduced (${introPct}%)`}
            size={72}
          />
        </div>
        <div>
          <p
            className="text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400"
            aria-label={`${introduced} of ${totalCards} introduced`}
          >
            <span>{format.number(introducedAnimated)}</span>
            <span className="text-base font-normal text-zinc-400 dark:text-zinc-500">
              {" / "}{format.number(totalCards)}
            </span>
          </p>
          <p className={cn("mt-0.5", mutedText)}>
            {t("speciesSeenAtLeastOnce")}
          </p>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// GenerationBreakdown
// ---------------------------------------------------------------------------

function GenerationBreakdown({ stats }: { stats: MasterySnapshot }) {
  const t = useTranslations("journey");
  const tCommon = useTranslations("common");
  return (
    <section aria-labelledby="gen-heading">
      <SectionHeading level={3} id="gen-heading" className="mb-3">
        {t("byGeneration")}
      </SectionHeading>
      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <div className="grid grid-cols-[1fr_auto] items-center border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          <span>{t("byGenerationColumn")}</span>
          <span className="text-right">{t("byGenerationMasteredTotal")}</span>
        </div>
        <ul role="list" className="text-sm">
          {stats.perGeneration.map((gen, idx) => {
            const masteredPct = pct(gen.mastered, gen.total);
            const isLast = idx === stats.perGeneration.length - 1;
            return (
              <li
                key={gen.gen}
                className={
                  isLast
                    ? ""
                    : "border-b border-zinc-100 dark:border-zinc-800/60"
                }
              >
                <Link
                  href={`/pokedex?gen=${gen.gen}`}
                  aria-label={tCommon("viewInPokedex", { name: gen.name })}
                  className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-zinc-50 focus:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-zinc-900 dark:focus:bg-zinc-900"
                >
                  <span className="min-w-0 text-foreground">{gen.name}</span>
                  <span className="flex max-w-full items-center justify-end gap-3">
                    <MeterBar
                      value={gen.mastered}
                      max={gen.total}
                      fillClass="bg-emerald-500"
                      label={`${gen.name}: ${gen.mastered} of ${gen.total} mastered (${masteredPct}%)`}
                      trackClass="dark:bg-zinc-800"
                      transitionClass=""
                      className="w-20 max-w-full shrink-0"
                    />
                    <span className="min-w-[64px] text-right tabular-nums text-zinc-500 dark:text-zinc-400">
                      {gen.mastered} / {gen.total}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function JourneyPage() {
  const t = useTranslations("journey");
  const { user, db } = useAuth();
  const { flags, anyFlagOn } = useSuperuser();
  const { locale: contextLocale } = usePokemonLocaleContext();
  const partner = usePartner();
  const { seed } = useSeed();
  const storageVersion = useLocalStorageKey(SESSION_STORAGE_KEY);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [committedVersion, setCommittedVersion] = useState<{
    settingsVersion: number;
    contextLocale: AppLocale;
  }>({ settingsVersion: 0, contextLocale });
  const reloadStateRef = useRef<JourneyReloadState>(createJourneyReloadState());
  const [cards, setCards] = useState<Awaited<ReturnType<typeof buildSession>> | null>(null);
  const [pokemonNameLocale, setPokemonNameLocale] = useState<AppLocale>("en");
  const [eligibilitySettings, setEligibilitySettings] = useState<EligibilitySettings>({
    evolutionCardsEnabled: true,
    reverseEvolutionCardsEnabled: false,
    cryCardsEnabled: false,
    alternateFormsEnabled: false,
    practiceScope: EMPTY_SCOPE,
  });
  const [currentStreak, setCurrentStreak] = useState<number | null>(null);
  const [streakDates, setStreakDates] = useState<string[]>([]);
  const [gradeLog, setGradeLog] = useState<Awaited<ReturnType<typeof loadGradeLog>>>([]);
  const [earnedBadgeIds, setEarnedBadgeIds] = useState<readonly string[]>([]);
  const [timeline, setTimeline] = useState<CollectionTimeline | null>(null);
  const [evolutionFamilies, setEvolutionFamilies] = useState<EvolutionFamily[] | null>(null);
  const [closeToMasteryEntries, setCloseToMasteryEntries] = useState<readonly CloseToMasteryEntry[] | null>(null);
  const [practiceSessionsCount, setPracticeSessionsCount] = useState<number | null>(null);

  // Re-run Journey load when settings change in the same tab (e.g. status-bar
  // language switcher) or another tab, without churning on unrelated UI writes
  // or self-emitted retroactive badge saves (#2339).
  useEffect(() => {
    const onReloadAction = (action: JourneyReloadAction) => {
      const transition = reduceJourneyReloadState(reloadStateRef.current, action);
      reloadStateRef.current = transition.state;
      if (transition.shouldReload) {
        setSettingsVersion(transition.state.reloadVersion);
      }
    };
    const onSettings = () =>
      onReloadAction({ type: "settingsSaved", settings: loadSettings() });
    const onStorage = (e: StorageEvent) => {
      if (isJourneySettingsStorageKey(e.key)) {
        onReloadAction({ type: "storageEvent", key: e.key, settings: loadSettings() });
      }
    };
    const listeners: ReadonlyArray<[string, EventListener]> = [
      [SETTINGS_SAVED_EVENT, onSettings],
      ["storage", onStorage as EventListener],
    ];
    for (const [ev, fn] of listeners) window.addEventListener(ev, fn);
    return () => {
      for (const [ev, fn] of listeners) window.removeEventListener(ev, fn);
    };
  }, []);

  useEffect(() => {
    if (seed === null) return; // wait for seed to load
    let cancelled = false;
    const currentSeed = seed; // capture non-null reference for async closure
    async function load() {
      const settings = loadSettings();
      reloadStateRef.current = reduceJourneyReloadState(reloadStateRef.current, {
        type: "loadStarted",
        settings,
      }).state;
      const activeLocale = resolveJourneyLocale(settings);
      const saved = await loadSession();
      if (cancelled) return;
      const localOpts = seedOptsFromSettings({
        ...settings,
        pokemonNameLocale: activeLocale,
      });
      let sessionCards: ReviewableCard[];
      if (saved !== null) {
        const { cards: hydrated, anyHealed } = hydrateSession(saved.cards, currentSeed.seedPokemon, currentSeed.seedEvolutionCards, undefined, localOpts);
        // Persist healed cards so the fixed point is durable across all entry
        // points, not only Practice (#1506).
        if (anyHealed) {
          await saveSession({ cards: hydrated, limits: saved.limits });
        }
        sessionCards = hydrated;
      } else {
        sessionCards = buildSession(currentSeed.seedPokemon, currentSeed.seedEvolutionCards, undefined, localOpts);
      }
      if (cancelled) return;
      const log = await loadGradeLog();
      if (cancelled) return;

      const dates = loadStreakData();
      // Compose review dates with any token-spend bridges so both the
      // current-streak counter and the longest-streak record reflect
      // preserved days (#1227). Defensive ?? covers test mocks that omit
      // the field.
      const effectiveDates = effectiveStreakDates(
        dates,
        settings.streakProtection?.spendDates ?? [],
      );
      const tz = settings.timezone ?? "UTC";
      const today = todayString(new Date(), tz);
      const streak = computeStreak(effectiveDates, today);

      // Retroactive badge award - mirrors the same logic in stats/page.tsx.
      // Never award retroactively while a superuser flag is on.
      if (!anyFlagOn) {
        // Scoped to the active pokemonNameLocale (#1851) - see the matching
        // comment in stats/page.tsx.
        const masteredIds = masteredSpeciesIds(
          sessionCards,
          false,
          activeLocale,
        );
        reloadStateRef.current = reduceJourneyReloadState(reloadStateRef.current, {
          type: "awardBadgesStart",
        }).state;
        try {
          awardNewBadges(masteredIds, new Date());
        } finally {
          reloadStateRef.current = reduceJourneyReloadState(reloadStateRef.current, {
            type: "awardBadgesEnd",
            settings: loadSettings(),
          }).state;
        }
      }
      const earnedIds = loadSettings().earnedBadges.map((e) => e.id);

      // Stage local state commits after both loadSession() and loadGradeLog()
      // complete so locale/cards never get ahead of the grade log. When no
      // cloud pull runs, React batches these with the timeline/wall/CTM
      // setters below into a single atomic render (#2339).
      setCards(sessionCards);
      setPokemonNameLocale(activeLocale);
      setCommittedVersion({ settingsVersion, contextLocale });
      // Defensive: older mocks and pre-#1668 settings blobs may omit `onboarding`.
      setPracticeSessionsCount(settings.onboarding?.practiceSessionsCount ?? 0);
      setEligibilitySettings({
        evolutionCardsEnabled: settings.evolutionCardsEnabled,
        reverseEvolutionCardsEnabled: settings.reverseEvolutionCardsEnabled,
        cryCardsEnabled: settings.cryCardsEnabled,
        alternateFormsEnabled: settings.alternateFormsEnabled,
        practiceScope: settings.practiceScope,
      });
      setStreakDates(effectiveDates);
      setCurrentStreak(streak);
      setGradeLog(log);
      setEarnedBadgeIds(earnedIds);

      // Use local cards by default; may be replaced by cloud cards below.
      let finalCards = sessionCards;

      if (db !== null && user !== null && !anyFlagOn) {
        // Gate duplicate cloud pull behind 60s staleness so opening Journey
        // right after SignInPull / visibility pull skips a redundant full pull.
        const lastPullMs = Date.parse(loadSyncStatus().lastPullAt ?? "");
        const pullIsFresh = Number.isFinite(lastPullMs) && Date.now() - lastPullMs < 60_000;
        if (!pullIsFresh) {
          // Hide stale deferred sections behind their per-section skeletons
          // while the cloud pull is in flight so a reload never leaves the
          // previous locale's timeline, evolution wall, or close-to-mastery
          // list visible alongside the new locale (#2339).
          setTimeline(null);
          setEvolutionFamilies(null);
          setCloseToMasteryEntries(null);
          try {
            const cloudRows = await pullSession(db, user.id);
            if (cancelled) return;
            if (cloudRows !== null) {
              const cloudCards = applyCloudAuthoritative(
                currentSeed.seedPokemon,
                currentSeed.seedEvolutionCards,
                cloudRows,
                localOpts,
              );
              setCards(cloudCards);
              finalCards = cloudCards;
            }
          } catch (err) {
            if (cancelled) return;
            console.warn("[journey] cloud hydration failed, falling back to local", err);
          }
        }
      }

      // Build the collection timeline with the final card set (local or cloud).
      // Locale-filtered (#1851): name cards for different pokemonNameLocales
      // share the same subjectKey, and the Map's last-entry-wins collapse let
      // whichever locale appeared last drive each species' forgetting
      // projection while non-overlapping species unioned across locales.
      const nameCardMap = new Map(
        finalCards
          .filter(
            (c) =>
              c.cardType === "name" &&
              (c.locale ?? "en") === activeLocale,
          )
          .map((c) => [c.subjectKey, c.state]),
      );
      const tl = buildCollectionTimeline({
        log,
        currentNameCards: nameCardMap,
        totalSpecies: currentSeed.seedPokemon.filter((p) => p.isDefaultForm).length,
        retentionTarget: settings.retentionTarget,
        forceAllMastered: flags.pretendAllMastered,
        locale: activeLocale,
      });
      setTimeline(tl);

      // Derive evolution families from the final card set.
      const evoFamilies = deriveEvolutionFamilies(
        finalCards as readonly ReviewableCard[],
        flags.pretendAllMastered,
      );
      setEvolutionFamilies(evoFamilies);

      // Derive close-to-mastery entries from the final card set.
      const ctm = deriveCloseToMastery(
        finalCards as readonly ReviewableCard[],
        flags.pretendAllMastered,
        activeLocale,
      );
      setCloseToMasteryEntries(ctm);
    }
    void load();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageVersion, settingsVersion, contextLocale, anyFlagOn, db, user, seed]);

  // Hide stale progress sections from the instant a locale or settings change
  // arrives until local reads (loadSession + loadGradeLog) commit for the new
  // locale, so context-driven Pokémon names (e.g. CloseToMastery) can never
  // render on top of the previous locale's progress (#2339).
  const isReloading =
    cards !== null &&
    (settingsVersion !== committedVersion.settingsVersion ||
      contextLocale !== committedVersion.contextLocale);

  // Scope DashboardSnapshotProvider to only the mastery axis on Journey,
  // avoiding computing and discarding 6 unused FSRS/forecast/difficulty axes.
  const snapshotOptions = useMemo(() => ({
    forceAllMastered: flags.pretendAllMastered,
    locale: pokemonNameLocale,
    include: ["mastery" as const],
  }), [flags.pretendAllMastered, pokemonNameLocale]);

  const snapshotInput = useMemo(() => {
    if (cards === null || isReloading) return null;
    return {
      cards,
      settings: eligibilitySettings,
      limits: DEFAULT_LIMITS,
      today: todayString(new Date()),
      options: snapshotOptions,
    };
  }, [cards, isReloading, eligibilitySettings, snapshotOptions]);

  useProvideDashboardSnapshotInput(snapshotInput);

  // Read the shared snapshot from context and extract the mastery axis.
  const dashboardSnapshot = useDashboardSnapshot();
  const masterySnapshot: MasterySnapshot | null = dashboardSnapshot?.mastery ?? null;

  const badgesToShow: readonly BadgeDefinition[] = useMemo(() => {
    if (flags.pretendAllMastered) return BADGE_CATALOG;
    const byId = new Map(BADGE_CATALOG.map((b) => [b.id, b]));
    const out: BadgeDefinition[] = [];
    for (const id of earnedBadgeIds) {
      const def = byId.get(id);
      if (def) out.push(def);
    }
    return out;
  }, [flags.pretendAllMastered, earnedBadgeIds]);

  // Mastered species IDs for the proximity hint in BadgeGallery, scoped to
  // the active pokemonNameLocale (#1851).
  const masteredIds: ReadonlySet<number> | undefined = useMemo(
    () =>
      cards !== null
        ? masteredSpeciesIds(cards, flags.pretendAllMastered, pokemonNameLocale)
        : undefined,
    [cards, flags.pretendAllMastered, pokemonNameLocale],
  );

  // Pass the full card array so computeRecords can apply species-level
  // (both-legs) mastery counting (#1448).
  const records: Records | null = useMemo(
    () =>
      cards !== null
        ? computeRecords(
            cards,
            gradeLog,
            streakDates,
            flags.pretendAllMastered,
            pokemonNameLocale,
          )
        : null,
    [cards, gradeLog, streakDates, flags.pretendAllMastered, pokemonNameLocale],
  );

  return (
    <PageShell width="reading">
      <h1 className={`mb-8 ${pageTitle}`}>
        {t("title")}
      </h1>

      {masterySnapshot === null || currentStreak === null || isReloading ? (
        <LoadingSkeleton ariaLabel={t("loadingAriaLabel")} />
      ) : (
        <div className="flex flex-col gap-12">

          {/* ──────────────────────────────────────────────────────────────
              1. YOUR PROGRESS super-section
              TrainerCard, GuestSignUpNudge (guest-only, after TrainerCard and
              before MilestoneShareButton), MilestoneShareButton,
              CollectionTimeline, Streak, Records.
          ─────────────────────────────────────────────────────────────── */}
          <section aria-labelledby="journey-progress-heading">
            <SectionHeading
              level={2}
              id="journey-progress-heading"
              className="mb-6 border-b border-zinc-200 pb-2 dark:border-zinc-800"
            >
              {t("superSectionProgress")}
            </SectionHeading>

            <div className="flex flex-col gap-10">
              {/* Trainer card */}
              <TrainerCard
                handle={
                  ((user?.user_metadata?.user_name as string | undefined) ??
                    (user?.user_metadata?.preferred_username as string | undefined) ??
                    null)
                }
                totalMastered={masterySnapshot.mastered}
                perGeneration={masterySnapshot.perGeneration}
                earnedBadges={badgesToShow}
                partner={partner}
              />

              {/* Guest sign-up value-prop nudge - shown to guests with real progress,
                  immediately after TrainerCard and before MilestoneShareButton so it
                  catches the eye (#1731 / #1729). Gate: masteredSpecies >= 10 OR
                  sessions >= 3 (#1668). Hidden for signed-in users and superuser mode. */}
              {user === null && !flags.pretendAllMastered && (
                <GuestSignUpNudge
                  masteredSpecies={masterySnapshot.mastered}
                  practiceSessionsCount={practiceSessionsCount}
                />
              )}

              {/* Milestone share - hidden during superuser sessions so fake
                  mastery cannot produce a real share card (#917). */}
              <MilestoneShareButton
                milestone={
                  anyFlagOn
                    ? null
                    : detectTopMilestone(masterySnapshot.mastered, masterySnapshot.perGeneration)
                }
              />

              {/* Collection timeline - the hero scrubber.
                  CollectionTimelineWidget owns its own <section aria-labelledby>
                  so we do NOT re-wrap it here (avoids duplicate heading ids).
                  Show a placeholder while the cloud pull is in flight so the
                  section's layout slot is reserved and nothing shifts when the
                  data lands (fixes #961). */}
              {timeline !== null ? (
                <CollectionTimelineWidget timeline={timeline} />
              ) : (
                <section aria-labelledby="timeline-heading">
                  <SectionHeading level={3} id="timeline-heading" className="mb-4">
                    {t("collectionTimeline")}
                  </SectionHeading>
                  <SkeletonBlock className="h-[200px] w-full" />
                </section>
              )}

              {/* Streak */}
              <section aria-labelledby="streak-heading">
                <SectionHeading level={3} id="streak-heading" className="mb-3">
                  {t("currentStreak")}
                </SectionHeading>
                {currentStreak > 0 ? (
                  <StatCard
                    label={t("daysInARow", { count: currentStreak })}
                    value={currentStreak}
                    accent="text-amber-500 dark:text-amber-400"
                  />
                ) : (
                  <p className={mutedText}>
                    {t("noStreak")}
                  </p>
                )}
              </section>

              {/* Records - RecordsCard owns its own <section aria-labelledby>
                  so we do NOT re-wrap it here. */}
              {records !== null ? (
                <RecordsCard records={records} />
              ) : null}
            </div>
          </section>

          {/* ──────────────────────────────────────────────────────────────
              2. COLLECTION super-section
              EvolutionWall, CloseToMastery, BadgeGallery.
          ─────────────────────────────────────────────────────────────── */}
          <section aria-labelledby="journey-collection-heading">
            <SectionHeading
              level={2}
              id="journey-collection-heading"
              className="mb-6 border-b border-zinc-200 pb-2 dark:border-zinc-800"
            >
              {t("superSectionCollection")}
            </SectionHeading>

            <div className="flex flex-col gap-10">
              {/* Evolution wall.
                  EvolutionWall owns its own <section aria-labelledby> (using
                  useId() for the heading id) so we do NOT re-wrap it here.
                  Per-section skeleton approach to avoid layout shift
                  while evolutionFamilies is still null (fixes #961). */}
              {evolutionFamilies !== null ? (
                <EvolutionWall families={evolutionFamilies} />
              ) : (
                <section aria-labelledby="evo-wall-heading">
                  <SectionHeading level={3} id="evo-wall-heading" className="mb-3">
                    {t("evolutionWall")}
                  </SectionHeading>
                  <SkeletonBlock className="h-10 w-full" />
                </section>
              )}

              {/* Close to mastery.
                  CloseToMastery owns its own <section aria-labelledby> so we
                  do NOT re-wrap it here.
                  Shown whenever the entries are loaded (even if empty - the
                  empty state is informative). Same skeleton approach used for
                  other deferred sections to avoid layout shift. */}
              {closeToMasteryEntries !== null ? (
                <CloseToMastery entries={closeToMasteryEntries} />
              ) : (
                <section aria-labelledby="ctm-heading">
                  <SectionHeading level={3} id="ctm-heading" className="mb-3">
                    {t("closeToMastery")}
                  </SectionHeading>
                  <SkeletonBlock className="h-10 w-full" />
                </section>
              )}

              {/* Badges */}
              <BadgeGallery
                earnedBadges={badgesToShow}
                forceAllMastered={flags.pretendAllMastered}
                masteredSpeciesIds={masteredIds}
              />
            </div>
          </section>

          {/* ──────────────────────────────────────────────────────────────
              3. BREAKDOWN super-section
              MasteryRings + explainer hint (immediately after), IntroducedRing,
              GenerationBreakdown, TypeBreakdown, LanguageBreakdown.
          ─────────────────────────────────────────────────────────────── */}
          <section aria-labelledby="journey-breakdown-heading">
            <SectionHeading
              level={2}
              id="journey-breakdown-heading"
              className="mb-6 border-b border-zinc-200 pb-2 dark:border-zinc-800"
            >
              {t("superSectionBreakdown")}
            </SectionHeading>

            <div className="flex flex-col gap-10">
              {/* Mastery rings */}
              <MasteryRings stats={masterySnapshot} />

              {/* Mastery-explainer hint - immediately after MasteryRings (#1731).
                  Renders for all users (empty and populated) until explicitly dismissed.
                  Uses a dedicated flag so existing users who pre-date this feature see
                  it on their next Journey visit (#1441). */}
              <OnboardingHint
                id="journeyMasteryExplainerDismissed"
                title={t("masteryExplainer.title")}
              >
                <p>{t("masteryExplainer.lockedBody")}</p>
                <p className="mt-1">{t("masteryExplainer.learningBody")}</p>
                <p className="mt-1">
                  {t("masteryExplainer.masteredBody")}
                </p>
                <p className="mt-1">{t("masteryExplainer.introducedNote")}</p>
              </OnboardingHint>

              {/* Introduced ring */}
              <IntroducedRing stats={masterySnapshot} />

              {/* Generation breakdown */}
              <GenerationBreakdown stats={masterySnapshot} />

              {/* Type breakdown */}
              <TypeBreakdown perType={masterySnapshot.perType} />

              {/* Language breakdown - only renders when >1 locale enrolled */}
              {cards !== null ? (
                <LanguageBreakdown
                  cards={cards}
                  gradeLog={gradeLog}
                  today={todayString(new Date())}
                />
              ) : null}
            </div>
          </section>

        </div>
      )}
    </PageShell>
  );
}
