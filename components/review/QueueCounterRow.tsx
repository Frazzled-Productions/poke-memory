"use client";

import { useTranslations } from "next-intl";

type Props = {
  newCount: number;
  learningCount: number;
  reviewCount: number;
};

export function QueueCounterRow({ newCount, learningCount, reviewCount }: Props) {
  const t = useTranslations("review.queue");
  return (
    // aria-live="off": the counts change on every grade and are not worth
    // announcing each time.
    <div
      className="mx-auto flex w-fit justify-center gap-4 rounded-full bg-surface/80 px-3 py-0.5 text-sm tabular-nums text-surface-fg"
      role="status"
      aria-live="off"
      aria-label={t("ariaLabel")}
    >
      <span>
        <span className="font-semibold text-blue-700 dark:text-blue-300">{newCount}</span>
        {" "}
        <span className="text-surface-muted">{t("new")}</span>
      </span>
      <span>
        <span className="font-semibold text-red-700 dark:text-red-300">{learningCount}</span>
        {" "}
        <span className="text-surface-muted">{t("learning")}</span>
      </span>
      <span>
        <span className="font-semibold text-green-800 dark:text-green-300">{reviewCount}</span>
        {" "}
        <span className="text-surface-muted">{t("review")}</span>
      </span>
    </div>
  );
}
