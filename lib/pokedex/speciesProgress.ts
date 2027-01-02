import type { AppLocale } from "@/i18n/locales";
import type { SeedPokemon } from "@/lib/pokemon/seed";
import type { PokemonCellData } from "@/lib/pokemon/filter";
import type { MasteryProgress } from "@/lib/pokedex/sort";
import type { ReviewableCard } from "@/lib/review/session";
import { classifyCard, type CardClass } from "@/lib/stats/derive";

const CARD_CLASS_RANK: Record<CardClass, number> = {
  locked: 0,
  learning: 1,
  mastered: 2,
};

function isBetterProgress(
  candidate: ReviewableCard,
  candidateClass: CardClass,
  existing: ReviewableCard,
  existingClass: CardClass,
): boolean {
  const rankDiff = CARD_CLASS_RANK[candidateClass] - CARD_CLASS_RANK[existingClass];
  if (rankDiff !== 0) return rankDiff > 0;
  if (candidate.state.reps !== existing.state.reps) {
    return candidate.state.reps > existing.state.reps;
  }
  return candidate.state.scheduledDays > existing.state.scheduledDays;
}

/**
 * Selects the authoritative card row for `(cardType, id, locale)`.
 *
 * Filters strictly to `(card.locale ?? "en") === locale` so an unseen row in
 * another language (e.g. an appended English row while studying in `ja`,
 * `zh-Hans`, or `zh-Hant`) can never overwrite or shadow a seen row
 * (#2290/#2344). When duplicate rows exist for the same `(cardType, id, locale)`,
 * prefers the highest-progress row (`mastered` > `learning` > `locked`).
 */
export function selectLocaleCard(
  cards: readonly ReviewableCard[],
  cardType: ReviewableCard["cardType"],
  id: number,
  locale: AppLocale,
): ReviewableCard | undefined {
  let best: ReviewableCard | undefined;
  let bestClass: CardClass | undefined;

  for (const card of cards) {
    if (card.cardType !== cardType || card.id !== id) continue;
    if ((card.locale ?? "en") !== locale) continue;
    if (best === undefined) {
      best = card;
      continue;
    }
    if (bestClass === undefined) bestClass = classifyCard(best);
    const candidateClass = classifyCard(card);
    if (isBetterProgress(card, candidateClass, best, bestClass)) {
      best = card;
      bestClass = candidateClass;
    }
  }

  return best;
}

/**
 * Derives Pokédex grid tile classes and the header `introduced` tally from one
 * shared locale-filtered pass over `cards`, guaranteeing tiles and header counts
 * always agree across all locales (`en`, `ja`, `zh-Hans`, `zh-Hant`) (#2290/#2344).
 */
export function derivePokedexGridProgress(
  cards: readonly ReviewableCard[] | null,
  defaultFormPokemon: readonly SeedPokemon[],
  locale: AppLocale,
): { introduced: number; enrichedPokemon: PokemonCellData[] } {
  const bestCardById = new Map<number, { card: ReviewableCard; cardClass: CardClass }>();

  if (cards !== null) {
    for (const card of cards) {
      if (card.cardType !== "name") continue;
      if ((card.locale ?? "en") !== locale) continue;
      const cardClass = classifyCard(card);
      const existing = bestCardById.get(card.id);
      if (
        existing === undefined ||
        isBetterProgress(card, cardClass, existing.card, existing.cardClass)
      ) {
        bestCardById.set(card.id, { card, cardClass });
      }
    }
  }

  let introduced = 0;
  const enrichedPokemon: PokemonCellData[] = defaultFormPokemon.map((p) => {
    const entry = bestCardById.get(p.id);
    const cardClass: CardClass = entry?.cardClass ?? "locked";
    if (cardClass !== "locked") introduced += 1;
    const masteryProgress: MasteryProgress | undefined =
      entry !== undefined && cardClass !== "locked"
        ? {
            reps: entry.card.state.reps,
            scheduledDays: entry.card.state.scheduledDays,
          }
        : undefined;
    return {
      ...p,
      cardClass,
      ...(masteryProgress !== undefined ? { masteryProgress } : {}),
    };
  });

  return { introduced, enrichedPokemon };
}
