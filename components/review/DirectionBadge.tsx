"use client";

import { useTranslations } from "next-intl";

export type CardDirection = "name" | "evolution" | "reverse-evolution" | "reverse" | "cry";

/** SVG path data for each card direction's icon (24 x 24 stroke icons). */
const MAGNIFIER = "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4";

const DIRECTION_ICONS: Record<CardDirection, string> = {
  name: MAGNIFIER,
  evolution: "M5 12h14m-6-6 6 6-6 6",
  "reverse-evolution": "M19 12H5m6-6-6 6 6 6",
  reverse: MAGNIFIER,
  cry: "M4 9v6h4l5 4V5L8 9H4Zm12 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12",
};

type DirectionLabelKey = "name" | "evolution" | "reverseEvolution" | "reverse" | "cry";

const DIRECTION_LABEL_KEY: Record<CardDirection, DirectionLabelKey> = {
  name: "name",
  evolution: "evolution",
  "reverse-evolution": "reverseEvolution",
  reverse: "reverse",
  cry: "cry",
};

type Props = {
  direction: CardDirection;
};

export function DirectionBadge({ direction }: Props) {
  const t = useTranslations("practice.direction");
  const icon = DIRECTION_ICONS[direction];
  const label = t(DIRECTION_LABEL_KEY[direction]);
  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-zinc-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3.5 w-3.5"
      >
        <path d={icon} />
      </svg>
      <span>{label}</span>
    </div>
  );
}
