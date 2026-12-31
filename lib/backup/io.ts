import {
  migrateReviewCard,
  readSessionForExport,
  type SavedSession,
  type SaveResult,
} from "@/lib/review/persistence";
import { loadSettings } from "@/lib/settings/persistence";
import { saveSessionAndSettings, settingsFromBackup } from "@/lib/sync/replaceLocal";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import { REVERSE_ID_OFFSET } from "@/lib/pokemon/seed-constants";
import { getSeedIfLoaded } from "@/lib/pokemon/seed-async";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import type { ReviewableCard, DailyLimits } from "@/lib/review/session";
import type { UserSettings } from "@/lib/settings/persistence";
import { BACKUP_VERSION, isBackupFile, type BackupFile } from "./schema";
import { isoDate } from "@/lib/utils/format-date";

// Lazy valid-id set - memoised only once the seed has loaded.
// Returns a new (empty) Set on each call until the seed is available so the
// caller falls through to the "not found" error path naturally.
let _validIdsCache: ReadonlySet<number> | null = null;

function getValidIds(): ReadonlySet<number> {
  if (_validIdsCache !== null) return _validIdsCache;
  const seed = getSeedIfLoaded();
  if (!seed) return new Set<number>();
  _validIdsCache = new Set<number>([
    ...seed.seedPokemon.map((p: SeedPokemon) => p.id),
    ...seed.seedEvolutionCards.map((e: { id: number }) => e.id),
    ...seed.seedPokemon.map((p: SeedPokemon) => REVERSE_ID_OFFSET + p.id),
  ]);
  return _validIdsCache;
}

export type ValidatedBackup = {
  cards: ReviewableCard[];
  limits: DailyLimits;
  settings: UserSettings;
};

export type ExportResult = { ok: true } | { ok: false; reason: "read-failed" };

/** Builds the serialisable backup payload and filename from a read session and settings. */
export function buildBackupPayload(
  session: SavedSession | null,
  settings: UserSettings,
  now: Date = new Date(),
): { backup: BackupFile; filename: string } {
  const effective = session ?? { cards: [], limits: DEFAULT_LIMITS };
  return {
    backup: {
      version: BACKUP_VERSION,
      exportedAt: now.toISOString(),
      cards: effective.cards,
      limits: effective.limits,
      settings,
    },
    filename: `poke-memory-backup-${isoDate(now)}.json`,
  };
}

export async function exportProgress(): Promise<ExportResult> {
  if (typeof window === "undefined") return { ok: true };

  const read = await readSessionForExport();
  if (!read.ok) {
    return { ok: false, reason: "read-failed" };
  }

  const settings = loadSettings();
  const { backup, filename } = buildBackupPayload(read.session, settings, new Date());

  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Defer revocation so the download has time to start before the URL is freed.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return { ok: true };
}

export async function validateBackup(
  file: File,
): Promise<{ ok: true; data: ValidatedBackup } | { ok: false; error: string }> {
  let parsed: unknown;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't a valid poke-memory backup." };
  }

  // Check version before full shape validation to surface a user-friendly error
  // when the file was produced by a newer version of the app.
  if (typeof parsed === "object" && parsed !== null) {
    const v = (parsed as Record<string, unknown>).version;
    if (v !== undefined && v !== BACKUP_VERSION) {
      return { ok: false, error: `Backup version ${v} isn't supported.` };
    }
  }

  if (!isBackupFile(parsed)) {
    return { ok: false, error: "This file isn't a valid poke-memory backup." };
  }

  const validIds = getValidIds();
  for (const card of parsed.cards) {
    if (validIds.size > 0 && !validIds.has(card.id)) {
      return { ok: false, error: "This file isn't a valid poke-memory backup." };
    }
  }

  // Null out stepStartedAt to prevent stale countdown timers after import.
  // ReviewSession's mount-time stamp loop will re-stamp any in-learning card
  // with null stepStartedAt as Date.now(), giving it a fresh step window - 
  // this is intentional: imported cards start a clean step rather than
  // inheriting a possibly-hours-old anchor from the backup.
  // Static seed fields (name, spriteUrl, evolvesInto) are intentionally kept
  // from the backup: every consumer calls hydrateSession after loadSession,
  // which refreshes them from the current seed. Calling hydrateSession here
  // would also add all seed cards missing from the backup - not the right
  // behaviour for a restore operation.
  const cards = parsed.cards.map(
    (card) =>
      ({
        ...card,
        state: { ...card.state, stepStartedAt: null },
      }) as ReviewableCard,
  );

  if (hasRepeatedCard(cards)) {
    return { ok: false, error: "This file isn't a valid poke-memory backup." };
  }

  return { ok: true, data: { cards, limits: parsed.limits, settings: parsed.settings } };
}

/**
 * True when two cards share a type, subject and language, so nothing says which
 * copy holds the player's progress. Older files have no subject key; it is worked
 * out on a copy, and retired cards that never get one are not compared.
 */
function hasRepeatedCard(cards: readonly ReviewableCard[]): boolean {
  const seen = new Set<string>();
  for (const card of cards) {
    const current = { ...card, state: { ...card.state } };
    migrateReviewCard(current);
    if (typeof current.subjectKey !== "string") continue;
    const key = `${current.cardType}:${current.subjectKey}:${current.locale}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

/** Replaces this device's cards and settings with the backup's, or changes nothing. */
export async function applyBackup(data: ValidatedBackup): Promise<SaveResult> {
  return saveSessionAndSettings(
    { cards: data.cards, limits: data.limits },
    settingsFromBackup(data.settings, loadSettings()),
  );
}
