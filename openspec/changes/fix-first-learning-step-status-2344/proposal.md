## Why

`lastReview` is set only when a card graduates or lapses (`lib/srs/scheduler.ts`), whereas `firstSeen` is stamped on the first grade. Because `classifyCard` (`lib/stats/derive.ts`) and `computeSpeciesLegStatuses` (`lib/stats/legStatus.ts`) treated `lastReview === null` as `locked`, a species in its first learning step stayed locked on the Pokédex grid and detail page, hiding its sprite, name, and first-reviewed date even though Pasture Next arrivals already listed it by name (#2344).

## What Changes

- Add `hasBeenSeen(state)` (`state.firstSeen !== null || state.lastReview !== null`) in `lib/stats/derive.ts`, update `classifyCard` to classify a card as `locked` only when `!hasBeenSeen(card.state)`, and align `computeStats` (`introduced`, `learning`, `locked`, `perGeneration`, `perType`) and `computePerGameStats` (`lib/stats/per-game.ts`) with `hasBeenSeen` so first-learning-step cards are never counted as locked on Stats.
- Delegate `computeSpeciesLegStatuses` in `lib/stats/legStatus.ts` to `classifyCard` as the single source of truth so per-leg status on the detail page matches the unlocked species state.
- Update `app/pokedex/page.tsx` to count introduced species and populate mastery progress from `classifyCard(card) !== "locked"` so the header matches the Pokédex tiles.
- Add red-before-green regression tests exercising Pokédex grid, detail disclosure, and Stats tallies together on the exact same first-Good `nextReview` state, plus a 1,000-iteration seeded invariant test covering `classifyCard`, `computeSpeciesLegStatuses`, `computeStats`, and Pasture `nextArrivals`.

## Capabilities

### Modified Capabilities

- `pokedex-and-pasture`: Update grid class, introduced count, and journey line / leg status requirements so a species in its first learning step (`firstSeen` set, `lastReview` null) reads as `learning`, counts as introduced, and shows its first-reviewed date immediately.
- `stats-and-streaks`: Update `Mastery is species-level with both legs (baseline)` so a card is `locked` only when both `firstSeen` and `lastReview` are null and Stats tallies (`introduced`, `learning`, `locked`, per-generation, per-type, per-game) align with `hasBeenSeen`.

## Impact

- `lib/stats/derive.ts` and `lib/stats/derive.test.ts`
- `lib/stats/per-game.ts` and `lib/stats/per-game.test.ts`
- `lib/stats/legStatus.ts` and `lib/stats/legStatus.test.ts`
- `app/pokedex/page.tsx` and `app/pokedex/page.test.tsx`
- `components/pokedex/PokemonDetailDisclosure.firstStep.test.tsx`
- No new UI chrome, buttons, settings, or copy strings.
