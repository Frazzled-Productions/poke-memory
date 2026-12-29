"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { tierForMilestone, type MilestoneTier } from "@/lib/streak/milestones";
import styles from "./MilestoneCelebration.module.css";

type Props = {
  milestone: number;
  onDismiss: () => void;
};

// Confetti piece counts by tier - more pieces for rarer milestones.
const CONFETTI_COUNT: Record<MilestoneTier, number> = {
  light: 8,
  standard: 14,
  major: 22,
};

// Burst radius by tier - majors scatter further.
const BURST_RADIUS: Record<MilestoneTier, number> = {
  light: 110,
  standard: 140,
  major: 180,
};

const COLORS = [
  "#f97316", // orange-500
  "#ef4444", // red-500
  "#eab308", // yellow-500
  "#22c55e", // green-500
  "#3b82f6", // blue-500
  "#a855f7", // purple-500
];

// Warm golden palette for major milestones - richer than the standard burst.
const MAJOR_COLORS = [
  "#fbbf24", // amber-400
  "#f59e0b", // amber-500
  "#f97316", // orange-500
  "#ef4444", // red-500
  "#fde047", // yellow-300
  "#fb923c", // orange-400
];

const DISMISS_MS = 4500;

// Sub-copy keys by milestone value; falls back to the tier default.
const MILESTONE_SUB_KEY: Partial<Record<number, "sub365" | "sub465" | "sub565">> = {
  365: "sub365",
  465: "sub465",
  565: "sub565",
};

const TIER_SUB_KEY = {
  light: "subLight",
  standard: "subStandard",
  major: "subMajor",
} as const satisfies Record<MilestoneTier, string>;

export function MilestoneCelebration({ milestone, onDismiss }: Props) {
  const t = useTranslations("streakCelebration");
  const tier = tierForMilestone(milestone);
  const count = CONFETTI_COUNT[tier];
  const radius = BURST_RADIUS[tier];
  const palette = tier === "major" ? MAJOR_COLORS : COLORS;

  useEffect(() => {
    const id = window.setTimeout(onDismiss, DISMISS_MS);
    return () => window.clearTimeout(id);
  }, [onDismiss]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onDismiss();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  return (
    <div
      className={`${styles.overlay} ${styles[`overlay--${tier}`]}`}
      role="status"
      aria-live="polite"
      aria-label={t("ariaLabel", { count: milestone })}
    >
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const dx = Math.cos(angle) * radius;
        const dy = Math.sin(angle) * radius;
        const rot = 180 + (i * 47) % 360;
        const color = palette[i % palette.length];
        return (
          <span
            key={i}
            className={styles.confetti}
            style={
              {
                background: color,
                animationDelay: `${i * 20}ms`,
                ["--dx" as string]: `${dx}px`,
                ["--dy" as string]: `${dy}px`,
                ["--rot" as string]: `${rot}deg`,
              } as React.CSSProperties
            }
          />
        );
      })}
      <button
        type="button"
        onClick={onDismiss}
        className={`${styles.banner} ${styles[`banner--${tier}`]}`}
      >
        <span className={styles.headline}>
          {milestone === 365
            ? t("headlineYear")
            : t("headline", { count: milestone })}
        </span>
        <span className={styles.sub}>
          {t(MILESTONE_SUB_KEY[milestone] ?? TIER_SUB_KEY[tier])}
        </span>
        <span className="sr-only">{t("dismiss")}</span>
      </button>
    </div>
  );
}
