import { describe, it, expect } from "vitest";
import { SUPPORTED_LOCALES, type AppLocale } from "@/i18n/locales";
import { KEY_SETTINGS } from "@/lib/storage/keys";
import {
  buildJourneySettingsFingerprint,
  createJourneyReloadState,
  isJourneySettingsStorageKey,
  reduceJourneyReloadState,
  resolveJourneyLocale,
  type JourneySettingsInput,
} from "./settingsReload";

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSettings(overrides: JourneySettingsInput = {}): JourneySettingsInput {
  return {
    activePokemonNameLocale: "en",
    pokemonNameLocale: "en",
    retentionTarget: 0.9,
    timezone: "UTC",
    streakProtection: {
      balance: 0,
      spendDates: [],
      daysSinceLastEarn: 0,
      lastEarnCheckDate: null,
      protectionEvents: [],
      lastAcknowledgedProtectionEventDate: null,
    },
    evolutionCardsEnabled: true,
    reverseEvolutionCardsEnabled: false,
    cryCardsEnabled: false,
    alternateFormsEnabled: false,
    practiceScope: { gens: [], types: [], presets: [] },
    earnedBadges: [],
    onboarding: {
      practiceSessionsCount: 0,
      guestSignUpNudgeDismissed: false,
      journeyMasteryExplainerDismissed: false,
    } as JourneySettingsInput["onboarding"],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Unit & edge-case tests
// ---------------------------------------------------------------------------

describe("settingsReload - resolveJourneyLocale and storage key filter", () => {
  it("prefers activePokemonNameLocale over pokemonNameLocale and falls back to en", () => {
    expect(
      resolveJourneyLocale({ activePokemonNameLocale: "ja", pokemonNameLocale: "en" }),
    ).toBe("ja");
    expect(resolveJourneyLocale({ pokemonNameLocale: "zh-Hant" })).toBe("zh-Hant");
    expect(resolveJourneyLocale({})).toBe("en");
  });

  it("matches only KEY_SETTINGS and null (storage.clear) for storage events", () => {
    expect(isJourneySettingsStorageKey(KEY_SETTINGS)).toBe(true);
    expect(isJourneySettingsStorageKey(null)).toBe(true);
    expect(isJourneySettingsStorageKey("poke-memory:review-session:v1")).toBe(false);
    expect(isJourneySettingsStorageKey("")).toBe(false);
  });

  it("produces distinct fingerprints for each supported locale and setting axis", () => {
    const base = buildJourneySettingsFingerprint(makeSettings());
    for (const loc of SUPPORTED_LOCALES) {
      const fp = buildJourneySettingsFingerprint(
        makeSettings({ activePokemonNameLocale: loc, pokemonNameLocale: loc }),
      );
      if (loc === "en") {
        expect(fp).toBe(base);
      } else {
        expect(fp).not.toBe(base);
      }
    }

    expect(
      buildJourneySettingsFingerprint(makeSettings({ retentionTarget: 0.85 })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(makeSettings({ timezone: "Asia/Tokyo" })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(makeSettings({ cryCardsEnabled: true })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(makeSettings({ alternateFormsEnabled: true })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(makeSettings({ reverseEvolutionCardsEnabled: true })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(makeSettings({ evolutionCardsEnabled: false })),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(
        makeSettings({ practiceScope: { gens: [1], types: ["fire"], presets: [] } }),
      ),
    ).not.toBe(base);
    expect(
      buildJourneySettingsFingerprint(
        makeSettings({
          earnedBadges: [{ id: "boulder", earnedAt: "2026-01-01T00:00:00Z" }],
        }),
      ),
    ).not.toBe(base);
    expect(buildJourneySettingsFingerprint({})).toBe(
      buildJourneySettingsFingerprint(makeSettings({ evolutionCardsEnabled: false })),
    );
  });

  it("suppresses self-triggered settingsSaved events during awardNewBadges and resumes afterwards", () => {
    const initial = makeSettings({ activePokemonNameLocale: "en", pokemonNameLocale: "en" });
    let state = reduceJourneyReloadState(createJourneyReloadState(), {
      type: "loadStarted",
      settings: initial,
    }).state;

    state = reduceJourneyReloadState(state, { type: "awardBadgesStart" }).state;
    const withBadge = makeSettings({
      activePokemonNameLocale: "en",
      pokemonNameLocale: "en",
      earnedBadges: [{ id: "boulder", earnedAt: "2026-01-01T00:00:00Z" }],
    });

    const duringAward = reduceJourneyReloadState(state, {
      type: "settingsSaved",
      settings: withBadge,
    });
    expect(duringAward.shouldReload).toBe(false);
    expect(duringAward.state.reloadVersion).toBe(0);

    state = reduceJourneyReloadState(duringAward.state, {
      type: "awardBadgesEnd",
      settings: withBadge,
    }).state;

    // Subsequent unrelated save still does not reload.
    const sameAfter = reduceJourneyReloadState(state, {
      type: "settingsSaved",
      settings: withBadge,
    });
    expect(sameAfter.shouldReload).toBe(false);

    // Subsequent locale switch DOES reload.
    const switchToJa = reduceJourneyReloadState(sameAfter.state, {
      type: "settingsSaved",
      settings: { ...withBadge, activePokemonNameLocale: "ja", pokemonNameLocale: "ja" },
    });
    expect(switchToJa.shouldReload).toBe(true);
    expect(switchToJa.state.reloadVersion).toBe(1);
  });

  it("triggers reload if settingsSaved arrives before the first loadStarted", () => {
    const initial = createJourneyReloadState();
    const res = reduceJourneyReloadState(initial, {
      type: "settingsSaved",
      settings: makeSettings({ activePokemonNameLocale: "ja", pokemonNameLocale: "ja" }),
    });
    expect(res.shouldReload).toBe(true);
    expect(res.state.reloadVersion).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Deterministic seeded property / invariant tests (300 seeds)
// ---------------------------------------------------------------------------

describe("settingsReload - deterministic seeded invariants (300 seeds)", () => {
  it("keeps Journey synchronized with every locale/setting change while never reloading on no-ops, unrelated storage keys, or self badge saves", () => {
    const SEEDS = 300;
    const STEPS_PER_SEED = 40;
    const timezones = ["UTC", "Europe/London", "Asia/Tokyo", "America/New_York"];
    const retentionTargets = [0.8, 0.85, 0.9, 0.95];

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed);
      const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;

      let currentSettings = makeSettings({
        activePokemonNameLocale: pick(SUPPORTED_LOCALES),
      });
      currentSettings = {
        ...currentSettings,
        pokemonNameLocale: currentSettings.activePokemonNameLocale,
      };

      let state = reduceJourneyReloadState(createJourneyReloadState(), {
        type: "loadStarted",
        settings: currentSettings,
      }).state;
      let loadedLocale: AppLocale = resolveJourneyLocale(currentSettings);
      let loadedFingerprint = buildJourneySettingsFingerprint(currentSettings);

      for (let step = 0; step < STEPS_PER_SEED; step += 1) {
        const roll = rand();
        const prevVersion = state.reloadVersion;

        if (roll < 0.3) {
          // Switch active Pokémon-name language via status bar (SETTINGS_SAVED_EVENT).
          const nextLocale = pick(SUPPORTED_LOCALES);
          const changed = nextLocale !== loadedLocale;
          currentSettings = {
            ...currentSettings,
            activePokemonNameLocale: nextLocale,
            pokemonNameLocale: nextLocale,
          };
          const transition = reduceJourneyReloadState(state, {
            type: "settingsSaved",
            settings: currentSettings,
          });
          state = transition.state;

          expect(transition.shouldReload).toBe(changed);
          expect(state.reloadVersion).toBe(prevVersion + (changed ? 1 : 0));
          if (transition.shouldReload) {
            // Simulate load() running with the new settings.
            state = reduceJourneyReloadState(state, {
              type: "loadStarted",
              settings: currentSettings,
            }).state;
            loadedLocale = resolveJourneyLocale(currentSettings);
            loadedFingerprint = buildJourneySettingsFingerprint(currentSettings);
          }
          // Invariant: after handling a locale switch, loadedLocale always matches active locale.
          expect(loadedLocale).toBe(nextLocale);
        } else if (roll < 0.45) {
          // Cross-tab KEY_SETTINGS or null storage event with a locale or timezone change.
          const nextLocale = pick(SUPPORTED_LOCALES);
          const nextTz = pick(timezones);
          const nextRetention = pick(retentionTargets);
          currentSettings = {
            ...currentSettings,
            activePokemonNameLocale: nextLocale,
            pokemonNameLocale: nextLocale,
            timezone: nextTz,
            retentionTarget: nextRetention,
          };
          const nextFp = buildJourneySettingsFingerprint(currentSettings);
          const changed = nextFp !== loadedFingerprint;
          const key = rand() < 0.8 ? KEY_SETTINGS : null;

          const transition = reduceJourneyReloadState(state, {
            type: "storageEvent",
            key,
            settings: currentSettings,
          });
          state = transition.state;

          expect(transition.shouldReload).toBe(changed);
          expect(state.reloadVersion).toBe(prevVersion + (changed ? 1 : 0));
          if (transition.shouldReload) {
            loadedLocale = resolveJourneyLocale(currentSettings);
            loadedFingerprint = nextFp;
          }
          expect(loadedLocale).toBe(nextLocale);
          expect(loadedFingerprint).toBe(nextFp);
        } else if (roll < 0.6) {
          // Unrelated storage key must NEVER trigger a reload, even if settings drifted.
          const transition = reduceJourneyReloadState(state, {
            type: "storageEvent",
            key: "poke-memory:due-count-by-locale",
            settings: {
              ...currentSettings,
              activePokemonNameLocale: "ja",
              pokemonNameLocale: "ja",
            },
          });
          state = transition.state;
          expect(transition.shouldReload).toBe(false);
          expect(state.reloadVersion).toBe(prevVersion);
        } else if (roll < 0.8) {
          // Unrelated UI-only settings save (hint dismissal) must NEVER trigger a reload.
          const toggled = !(
            (currentSettings.onboarding as { guestSignUpNudgeDismissed?: boolean } | undefined)
              ?.guestSignUpNudgeDismissed ?? false
          );
          currentSettings = {
            ...currentSettings,
            onboarding: {
              ...(currentSettings.onboarding as Record<string, unknown>),
              practiceSessionsCount: currentSettings.onboarding?.practiceSessionsCount ?? 0,
              guestSignUpNudgeDismissed: toggled,
            } as JourneySettingsInput["onboarding"],
          };
          const transition = reduceJourneyReloadState(state, {
            type: "settingsSaved",
            settings: currentSettings,
          });
          state = transition.state;
          expect(transition.shouldReload).toBe(false);
          expect(state.reloadVersion).toBe(prevVersion);
        } else {
          // Self-triggered retroactive badge award inside load() must NEVER trigger a reload.
          state = reduceJourneyReloadState(state, { type: "awardBadgesStart" }).state;
          const badgeId = `badge-${step}`;
          currentSettings = {
            ...currentSettings,
            earnedBadges: [
              ...(currentSettings.earnedBadges ?? []),
              { id: badgeId, earnedAt: "2026-01-01T00:00:00Z" },
            ],
          };
          const during = reduceJourneyReloadState(state, {
            type: "settingsSaved",
            settings: currentSettings,
          });
          expect(during.shouldReload).toBe(false);
          expect(during.state.reloadVersion).toBe(prevVersion);

          state = reduceJourneyReloadState(during.state, {
            type: "awardBadgesEnd",
            settings: currentSettings,
          }).state;
          loadedFingerprint = buildJourneySettingsFingerprint(currentSettings);
          expect(state.suppressingSelfSave).toBe(false);
          expect(state.reloadVersion).toBe(prevVersion);
        }

        // Global invariants at every step.
        expect(state.reloadVersion).toBeGreaterThanOrEqual(prevVersion);
        expect(state.suppressingSelfSave).toBe(false);
      }
    }
  });
});
