/**
 * lib/journey/settingsReload.ts
 *
 * Pure core for deciding when the Journey page should reload in response to
 * settings changes (same-tab `SETTINGS_SAVED_EVENT` or cross-tab `storage`
 * events for `KEY_SETTINGS`) without looping on self-emitted retroactive badge
 * saves or churning on unrelated UI preference writes (#2339).
 */

import { DEFAULT_LOCALE, type AppLocale } from "@/i18n/locales";
import type { UserSettings } from "@/lib/settings/persistence";
import { KEY_SETTINGS } from "@/lib/storage/keys";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Subset of `UserSettings` fields that influence Journey page derivations. */
export type JourneySettingsInput = Partial<
  Pick<
    UserSettings,
    | "activePokemonNameLocale"
    | "pokemonNameLocale"
    | "retentionTarget"
    | "timezone"
    | "streakProtection"
    | "evolutionCardsEnabled"
    | "reverseEvolutionCardsEnabled"
    | "cryCardsEnabled"
    | "alternateFormsEnabled"
    | "practiceScope"
    | "earnedBadges"
    | "onboarding"
  >
>;

export type JourneyReloadState = {
  /** Fingerprint of the most recent Journey-relevant settings observed. */
  readonly lastFingerprint: string | null;
  /** Monotonically increasing version bumped whenever Journey must reload. */
  readonly reloadVersion: number;
  /** True while Journey's own retroactive badge award is executing. */
  readonly suppressingSelfSave: boolean;
};

export type JourneyReloadAction =
  | { type: "loadStarted"; settings: JourneySettingsInput }
  | { type: "awardBadgesStart" }
  | { type: "awardBadgesEnd"; settings: JourneySettingsInput }
  | { type: "settingsSaved"; settings: JourneySettingsInput }
  | { type: "storageEvent"; key: string | null; settings: JourneySettingsInput };

export type JourneyReloadTransition = {
  readonly state: JourneyReloadState;
  readonly shouldReload: boolean;
};

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/**
 * Resolves the active Pokémon-name locale for Journey using the same precedence
 * as `PokemonLocaleContext`: `activePokemonNameLocale` is authoritative,
 * `pokemonNameLocale` is the back-compat alias, and `DEFAULT_LOCALE` ("en") is
 * the safety net.
 */
export function resolveJourneyLocale(settings: JourneySettingsInput): AppLocale {
  return settings.activePokemonNameLocale ?? settings.pokemonNameLocale ?? DEFAULT_LOCALE;
}

/**
 * Returns true when a browser `storage` event key may have changed settings
 * (`KEY_SETTINGS` for a specific write, or `null` for `localStorage.clear()`).
 */
export function isJourneySettingsStorageKey(key: string | null): boolean {
  return key === null || key === KEY_SETTINGS;
}

/**
 * Computes a deterministic fingerprint over the settings fields that affect
 * Journey's rendered snapshot, timeline, close-to-mastery list, badges, streak,
 * and records. Unrelated UI-only flags (such as hint dismissals) are excluded
 * so dismissing an onboarding hint does not force a full IDB/timeline reload.
 */
export function buildJourneySettingsFingerprint(settings: JourneySettingsInput): string {
  const locale = resolveJourneyLocale(settings);
  const retentionTarget = settings.retentionTarget ?? 0.9;
  const timezone = settings.timezone ?? "UTC";
  const spendDates = (settings.streakProtection?.spendDates ?? []).join(",");
  const flags = [
    settings.evolutionCardsEnabled ? "1" : "0",
    settings.reverseEvolutionCardsEnabled ? "1" : "0",
    settings.cryCardsEnabled ? "1" : "0",
    settings.alternateFormsEnabled ? "1" : "0",
  ].join("");
  const scope = settings.practiceScope;
  const scopeKey = scope
    ? `${scope.gens.join(",")};${scope.types.join(",")};${scope.presets.join(",")}`
    : ";;";
  const badges = (settings.earnedBadges ?? []).map((b) => b.id).join(",");
  const sessions = settings.onboarding?.practiceSessionsCount ?? 0;

  return [
    locale,
    String(retentionTarget),
    timezone,
    spendDates,
    flags,
    scopeKey,
    badges,
    String(sessions),
  ].join("|");
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

export function createJourneyReloadState(): JourneyReloadState {
  return {
    lastFingerprint: null,
    reloadVersion: 0,
    suppressingSelfSave: false,
  };
}

function applyExternalSettings(
  state: JourneyReloadState,
  settings: JourneySettingsInput,
): JourneyReloadTransition {
  if (state.suppressingSelfSave) {
    return { state, shouldReload: false };
  }
  const nextFingerprint = buildJourneySettingsFingerprint(settings);
  if (state.lastFingerprint !== null && nextFingerprint === state.lastFingerprint) {
    return { state, shouldReload: false };
  }
  return {
    state: {
      ...state,
      lastFingerprint: nextFingerprint,
      reloadVersion: state.reloadVersion + 1,
    },
    shouldReload: true,
  };
}

export function reduceJourneyReloadState(
  state: JourneyReloadState,
  action: JourneyReloadAction,
): JourneyReloadTransition {
  switch (action.type) {
    case "loadStarted":
      return {
        state: {
          ...state,
          lastFingerprint: buildJourneySettingsFingerprint(action.settings),
        },
        shouldReload: false,
      };
    case "awardBadgesStart":
      return {
        state: {
          ...state,
          suppressingSelfSave: true,
        },
        shouldReload: false,
      };
    case "awardBadgesEnd":
      return {
        state: {
          ...state,
          suppressingSelfSave: false,
          lastFingerprint: buildJourneySettingsFingerprint(action.settings),
        },
        shouldReload: false,
      };
    case "settingsSaved":
      return applyExternalSettings(state, action.settings);
    case "storageEvent":
      if (!isJourneySettingsStorageKey(action.key)) {
        return { state, shouldReload: false };
      }
      return applyExternalSettings(state, action.settings);
  }
}
