/**
 * Replacing this device's data with another copy of it: Keep cloud and Keep local
 * at sign-in, Restore from cloud, and a guest's backup file. A background pull
 * merges instead (`pullAndMerge`).
 *
 * Two rules hold on every path (#2353, #2317, #2459):
 *   - device-only settings (`DEVICE_LOCAL_KEYS`) never cross, in or out;
 *   - a failed save changes nothing on this device.
 */
import type { EvolutionCard, SeedPokemon } from "@/lib/pokemon/seed";
import type { AppLocale } from "@/i18n/locales";
import { saveGradeLog, type GradeLogEntry } from "@/lib/gradelog/persistence";
import {
  loadSession,
  replaceSession,
  bumpSessionStorageKey,
  type SavedSession,
  type SaveResult,
} from "@/lib/review/persistence";
import { seedOptsFromSettings } from "@/lib/review/seedOpts";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import {
  DEVICE_LOCAL_KEYS,
  keepDeviceFavouriteKeys,
  preserveDeviceLocalKeys,
} from "@/lib/settings/lastPushedSnapshot";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  resolveActiveLocale,
  saveSettings,
  validateLearningLocales,
  type UserSettings,
} from "@/lib/settings/persistence";
import { KEY_SETTINGS } from "@/lib/storage/keys";
import { writeLocalStorage, writeLocalStorageRaw } from "@/lib/storage/writeLocalStorage";
import { saveStreakData } from "@/lib/streak/persistence";
import {
  applyCloudAuthoritative,
  maxCloudUpdatedAt,
  mergeCloudIntoLocalSilent,
  type CloudRow,
} from "@/lib/sync/cloud";
import { pageIsStale } from "@/lib/sync/deviceOwner";
import { loadSyncStatus, saveSyncStatus } from "@/lib/sync/persistence";
import { mergeLearnedLocales, mergeRemovedLocales, type RegionalPrefs } from "@/lib/sync/settings";

type LocaleSets = Pick<UserSettings, "learningLocales" | "removedLocales">;

/** A stored blob's locale sets, promoting the single locale kept before #1484. */
function localeSetsOf(blob: Partial<UserSettings>): LocaleSets {
  return {
    learningLocales: validateLearningLocales(blob.learningLocales ?? ["en", blob.pokemonNameLocale]),
    removedLocales: mergeRemovedLocales(blob.removedLocales, null),
  };
}

/**
 * The locale union a pull uses, except that a language enrolled on the side the
 * player chose stays, even if the other side once removed it.
 */
function unionLocales(chosen: LocaleSets, other: LocaleSets): LocaleSets {
  const removedLocales = mergeRemovedLocales(chosen.removedLocales, other.removedLocales).filter(
    (l) => !chosen.learningLocales.includes(l),
  );
  return {
    learningLocales: mergeLearnedLocales(chosen.learningLocales, other.learningLocales, removedLocales),
    removedLocales,
  };
}

/** `settings` with this device's own visit count and active language. */
function withDeviceKeys(settings: UserSettings, local: UserSettings): UserSettings {
  const activePokemonNameLocale: AppLocale = resolveActiveLocale(
    local.activePokemonNameLocale,
    null,
    settings.learningLocales,
  );
  return {
    ...preserveDeviceLocalKeys(settings, local),
    activePokemonNameLocale,
    pokemonNameLocale: activePokemonNameLocale,
  };
}

/** The settings to store here when the cloud's copy replaces `local`. */
export function settingsFromCloud(cloud: Partial<UserSettings>, local: UserSettings): UserSettings {
  const settings = {
    ...DEFAULT_SETTINGS,
    ...cloud,
    ...unionLocales(localeSetsOf(cloud), local),
  };
  return keepDeviceFavouriteKeys(withDeviceKeys(settings, local), cloud, local).settings;
}

/** The settings to store here when a backup file replaces `local`. */
export function settingsFromBackup(backup: UserSettings, local: UserSettings): UserSettings {
  return withDeviceKeys({ ...backup, ...localeSetsOf(backup) }, local);
}

/**
 * What to push when the player keeps `local` over the cloud's copy. With no
 * cloud copy to hand (none, or the read failed) the locale sets are left out, so
 * the next pull merges them instead of this push overwriting removals.
 */
export function settingsForKeepLocal(
  local: UserSettings,
  cloud: Partial<UserSettings> | null,
): Partial<UserSettings> {
  const patch: Partial<UserSettings> = { ...local };
  for (const key of DEVICE_LOCAL_KEYS) delete patch[key];
  if (cloud === null) {
    delete patch.learningLocales;
    delete patch.removedLocales;
    return patch;
  }
  return { ...patch, ...unionLocales(local, localeSetsOf(cloud)) };
}

/**
 * Saves the session and the settings together. If either write fails, this device
 * keeps what it had, and the open page can carry on without a reload.
 *
 * The settings go first because they are small enough to put back. They are
 * written quietly: saveSettings announces a save, and AutoSyncOnChange would push
 * settings this device might not keep.
 */
export async function saveSessionAndSettings(
  session: SavedSession,
  settings: UserSettings,
): Promise<SaveResult> {
  const previous = window.localStorage.getItem(KEY_SETTINGS);
  if (!writeLocalStorage(KEY_SETTINGS, settings)) return { ok: false, reason: "unknown" };

  const saved = await replaceSession(session);
  if (!saved.ok) {
    // The settings there now may be another account's.
    if (pageIsStale()) return saved;
    if (previous === null) window.localStorage.removeItem(KEY_SETTINGS);
    else writeLocalStorageRaw(KEY_SETTINGS, previous);
    return saved;
  }
  saveSettings(settings);
  return saved;
}

export type CloudCopy = {
  rows: CloudRow[];
  settings: UserSettings | null;
  settingsUpdatedAt: string | null;
  /** Leave out when the caller did not read it. */
  lastResetAt?: string | null;
  prefs: RegionalPrefs | null;
  streak: string[] | null;
  gradeLog: GradeLogEntry[] | null;
};

/**
 * Makes the cloud's copy this device's data. A null part was not read, and keeps
 * its local value. Nothing changes, sync cursors included, unless the cards and
 * settings were both saved.
 */
export async function replaceLocalWithCloud(
  cloud: CloudCopy,
  seed: { seedPokemon: readonly SeedPokemon[]; seedEvolutionCards: readonly EvolutionCard[] } | null,
  ownerUserId?: string,
): Promise<SaveResult> {
  const local = loadSettings();
  const settings = cloud.settings === null ? { ...local } : settingsFromCloud(cloud.settings, local);
  if (cloud.prefs !== null) {
    const { timezone, dateFormat, pushNotificationHour } = cloud.prefs;
    if (timezone !== null) settings.timezone = timezone;
    if (dateFormat !== null) settings.dateFormat = dateFormat;
    if (pushNotificationHour !== null) settings.pushNotificationHour = pushNotificationHour;
  }

  const seedPokemon = seed?.seedPokemon ?? [];
  const seedEvolutionCards = seed?.seedEvolutionCards ?? [];
  const rebuilt = applyCloudAuthoritative(
    seedPokemon,
    seedEvolutionCards,
    cloud.rows,
    seedOptsFromSettings(settings),
  );
  // The rebuild covers the active language only. Add the other languages' rows,
  // as a pull does, so their progress is not missing until the next one.
  const cards = mergeCloudIntoLocalSilent(rebuilt, cloud.rows, null, seedPokemon, seedEvolutionCards);
  const limits = (await loadSession())?.limits ?? DEFAULT_LIMITS;

  const saved = await saveSessionAndSettings({ cards, limits }, settings);
  if (!saved.ok) return saved;

  if (cloud.streak !== null) saveStreakData([...cloud.streak].sort());
  if (cloud.gradeLog !== null) await saveGradeLog(cloud.gradeLog);

  // Advance every cursor so the next pullAndMerge starts from a non-null anchor
  // (#293, #577), and stamp the owner so guardAccountSwitch knows it (#1712).
  const status = loadSyncStatus();
  saveSyncStatus({
    ...status,
    lastPullAt: maxCloudUpdatedAt(cloud.rows),
    lastSettingsPullAt: cloud.settingsUpdatedAt ?? status.lastSettingsPullAt,
    lastSeenResetAt: cloud.lastResetAt ?? status.lastSeenResetAt,
    ownerUserId: ownerUserId ?? status.ownerUserId,
    claimPending: false,
  });
  // Wake an open Stats mount (streak and grade log are read on the session key).
  bumpSessionStorageKey();
  return saved;
}
