import { BADGE_CATALOG, type BadgeDefinition } from "@/lib/badges/catalog";
import { checkBadges } from "@/lib/badges/check";
import { loadSettings, saveSettings } from "@/lib/settings/persistence";

/**
 * Saves every badge `masteredIds` newly earns and returns them.
 *
 * Settings are read here, at the moment of the save. The callers all reach this
 * point after an await or a timeout, and a copy read before that would put back
 * whatever another writer saved meanwhile: the streak-protection step, a
 * background pull (#2352).
 */
export function awardNewBadges(masteredIds: ReadonlySet<number>, now: Date): readonly BadgeDefinition[] {
  const settings = loadSettings();
  const newlyEarned = checkBadges(
    masteredIds,
    BADGE_CATALOG,
    new Set(settings.earnedBadges.map((b) => b.id)),
  );
  if (newlyEarned.length > 0) {
    const earnedAt = now.toISOString();
    saveSettings({
      ...settings,
      earnedBadges: [
        ...settings.earnedBadges,
        ...newlyEarned.map((b) => ({ id: b.id, earnedAt })),
      ],
    });
  }
  return newlyEarned;
}
