"use client";
import { useState, useEffect } from "react";
import { loadSession } from "@/lib/review/persistence";
import { classifyCard, isMastered } from "@/lib/stats/derive";
import type { CardClass } from "@/lib/stats/derive";
import { usePokemonLocaleContext } from "@/lib/i18n/PokemonLocaleContext";
import { selectLocaleCard } from "@/lib/pokedex/speciesProgress";
// Import numeric constant from seed-builder (no JSON dependency) so this
// module does not force the seed JSON into the boot chunk.
import { REVERSE_ID_OFFSET } from "@/lib/pokemon/seed-builder";

/** "pending" = hydration not yet complete; CardClass = resolved. */
export type CardClassOrPending = CardClass | "pending";

/**
 * Derive the card class (locked / learning / mastered) for a given Pokémon ID
 * in the active Pokémon-name locale, using species-level mastery: a tile shows
 * "mastered" only when BOTH the name card AND the paired reverse card have
 * cleared the FSRS gate (#1448/#1234/#2290/#2344).
 */
export function useCardClass(id: number): CardClassOrPending {
  const { locale } = usePokemonLocaleContext();
  const [cardClass, setCardClass] = useState<CardClassOrPending>("pending");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const session = await loadSession();
      if (cancelled) return;
      if (session === null) {
        setCardClass("locked");
        return;
      }
      const nameCard = selectLocaleCard(session.cards, "name", id, locale);
      if (nameCard === undefined) {
        setCardClass("locked");
        return;
      }

      // Species-level mastery: the name card AND the paired reverse card must
      // both have cleared the FSRS gate before the tile shows "mastered" (#1448).
      const nameClass = classifyCard(nameCard);
      if (nameClass !== "mastered") {
        // Either locked or learning - no need to check the reverse leg.
        setCardClass(nameClass);
        return;
      }

      // Name card is individually mastered - check the reverse leg in the same locale.
      const reverseId = REVERSE_ID_OFFSET + id;
      const reverseCard = selectLocaleCard(session.cards, "reverse", reverseId, locale);
      if (reverseCard !== undefined && isMastered(reverseCard.state)) {
        setCardClass("mastered");
      } else {
        // Name card mastered but reverse is not - species not yet fully mastered.
        setCardClass("learning");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, locale]);

  return cardClass;
}
