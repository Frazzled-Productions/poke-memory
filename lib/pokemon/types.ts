export const POKEMON_TYPES: readonly string[] = [
  "bug",
  "dark",
  "dragon",
  "electric",
  "fairy",
  "fighting",
  "fire",
  "flying",
  "ghost",
  "grass",
  "ground",
  "ice",
  "normal",
  "poison",
  "psychic",
  "rock",
  "steel",
  "water",
] as const;

/**
 * Type badge palette. Every fill is a literal hex arbitrary value so the unit
 * test (`types.test.ts`) can measure the exact rendered colour and enforce
 * WCAG AA (>= 4.5:1) between the badge text and its fill for all 18 types.
 * Bright fills (electric, ice, flying, steel, fairy) carry dark text; the rest
 * use the deepest shade that still reads as the type's hue under white text.
 * Before this palette 10 of 18 badges failed AA (bug 1.98:1, grass 2.28:1).
 */
export const TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  normal:   { bg: "bg-[#78716c]", text: "text-white" },
  fire:     { bg: "bg-[#c2410c]", text: "text-white" },
  water:    { bg: "bg-[#2563eb]", text: "text-white" },
  electric: { bg: "bg-[#facc15]", text: "text-zinc-900" },
  grass:    { bg: "bg-[#15803d]", text: "text-white" },
  ice:      { bg: "bg-[#67e8f9]", text: "text-zinc-900" },
  fighting: { bg: "bg-[#b91c1c]", text: "text-white" },
  poison:   { bg: "bg-[#9333ea]", text: "text-white" },
  ground:   { bg: "bg-[#b45309]", text: "text-white" },
  flying:   { bg: "bg-[#a5b4fc]", text: "text-zinc-900" },
  psychic:  { bg: "bg-[#be185d]", text: "text-white" },
  bug:      { bg: "bg-[#4d7c0f]", text: "text-white" },
  rock:     { bg: "bg-[#a16207]", text: "text-white" },
  ghost:    { bg: "bg-[#6d28d9]", text: "text-white" },
  dragon:   { bg: "bg-[#4338ca]", text: "text-white" },
  dark:     { bg: "bg-[#27272a]", text: "text-white" },
  steel:    { bg: "bg-[#94a3b8]", text: "text-zinc-900" },
  fairy:    { bg: "bg-[#f9a8d4]", text: "text-zinc-900" },
};
