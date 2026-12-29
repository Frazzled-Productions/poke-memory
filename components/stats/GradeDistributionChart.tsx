"use client";

import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslations, useFormatter } from "next-intl";
import { GRADE_CLASSES, GRADE_PALETTE } from "@/lib/theme/grade-palette";
import type { GradeDistribution, GradeTrendPoint } from "@/lib/stats/grade-distribution";
import { cardPanel, chartTickText, chartTooltipCard, mutedText, mutedTextXs, statValue, sectionHeadingSm } from "@/lib/utils/class-names";

// ---------------------------------------------------------------------------
// Colour palette - consistent with GradeBreakdownBar and the Stats accent vocabulary
// ---------------------------------------------------------------------------

const GRADE_COLOURS = {
  again: GRADE_PALETTE.again.fill,
  hard: GRADE_PALETTE.hard.fill,
  good: GRADE_PALETTE.good.fill,
  easy: GRADE_PALETTE.easy.fill,
} as const;

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

type TooltipPayload = {
  weekStart: string;
  weekLabel: string;
  again: number;
  hard: number;
  good: number;
  easy: number;
  total: number;
};

function ChartTooltip({ active, payload }: { active?: boolean; payload?: readonly unknown[] }) {
  const format = useFormatter();
  const tGD = useTranslations("stats.gradeDistribution");
  const tPractice = useTranslations("practice");
  if (!active || !payload || payload.length === 0) return null;
  const d = (payload[0] as { payload: TooltipPayload }).payload;
  const gradeRows = [
    { label: tPractice("again"), key: "again" as const, count: d.again },
    { label: tPractice("hard"),  key: "hard" as const,  count: d.hard },
    { label: tPractice("good"),  key: "good" as const,  count: d.good },
    { label: tPractice("easy"),  key: "easy" as const,  count: d.easy },
  ];
  return (
    <div className={chartTooltipCard}>
      <p className="mb-1 font-semibold text-foreground">
        {tGD("tooltipWeekOf", { weekStart: d.weekLabel ?? d.weekStart })}
      </p>
      {gradeRows.map(({ label, key, count }) => (
        <p key={key} className={statValue}>
          <span
            className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
            style={{ backgroundColor: GRADE_COLOURS[key] }}
          />
          {label}: {format.number(count)}
        </p>
      ))}
      <p className="mt-1 border-t border-zinc-100 pt-1 tabular-nums text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
        {tGD("tooltipTotal", { count: format.number(d.total) })}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

type Props = {
  /** Overall grade totals, from `computeGradeDistribution`. */
  distribution: GradeDistribution;
  /**
   * Weekly trend points from `computeGradeTrend` (up to 12 weeks, leading
   * zeros trimmed). An empty array means no complete weeks of history exist
   * yet in the window.
   */
  trend: readonly GradeTrendPoint[];
};

// ---------------------------------------------------------------------------
// Mini stacked bar (overall distribution) - pure CSS, mirrors GradeBreakdownBar
// ---------------------------------------------------------------------------

function OverallBar({ distribution }: { distribution: GradeDistribution }) {
  const format = useFormatter();
  const tPractice = useTranslations("practice");
  const tGD = useTranslations("stats.gradeDistribution");
  const { again, hard, good, easy, total } = distribution;
  if (total === 0) return null;

  const segments = [
    { key: "again" as const, label: tPractice("again"), count: again, color: GRADE_CLASSES.again.dot },
    { key: "hard" as const,  label: tPractice("hard"),  count: hard,  color: GRADE_CLASSES.hard.dot },
    { key: "good" as const,  label: tPractice("good"),  count: good,  color: GRADE_CLASSES.good.dot },
    { key: "easy" as const,  label: tPractice("easy"),  count: easy,  color: GRADE_CLASSES.easy.dot },
  ];

  return (
    <div className="mb-4">
      <div
        className="flex h-4 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
        role="img"
        aria-label={tGD("allTimeMixAriaLabel", { again, hard, good, easy })}
      >
        {segments.map(({ key, count, color }) =>
          count > 0 ? (
            <div
              key={key}
              className={`${color} transition-all`}
              style={{ width: `${(count / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <ul
        role="list"
        className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 ${mutedTextXs}`}
      >
        {segments.map(({ key, label, count, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${color}`} />
            <span className="tabular-nums">
              {label}: {format.number(count)} (
              {total > 0 ? Math.round((count / total) * 100) : 0}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main chart component
// ---------------------------------------------------------------------------

/**
 * Stacked bar chart showing grade-button volume per week over the available
 * history window (up to 12 complete weeks), plus an overall distribution bar
 * for context.
 *
 * Derives from review history (`grade_log`), not mastery state, so it is
 * intentionally NOT affected by the `pretendAllMastered` superuser flag.
 */
export function GradeDistributionChart({ distribution, trend }: Props) {
  const t = useTranslations("stats");
  const tGD = useTranslations("stats.gradeDistribution");
  const format = useFormatter();
  // With leading zeros trimmed by `computeGradeTrend`, a non-empty `trend`
  // array always contains at least one week with data.
  const hasTrendData = trend.length > 0;

  // X-axis tick: show the day-of-month for the week start date.
  function weekLabel(weekStart: string): string {
    const [, m, d] = weekStart.split("-");
    return `${parseInt(m)}/${parseInt(d)}`;
  }

  const weekCount = trend.length;
  const subheading =
    weekCount === 0
      ? tGD("weeklyVolumeHeading")
      : weekCount === 12
        ? tGD("weeklyVolumeHeadingComplete", { count: weekCount })
        : tGD("weeklyVolumeHeadingWithCount", { count: weekCount });

  const chartData = trend.map((p) => ({
    ...p,
    weekLabel: weekLabel(p.weekStart),
  }));

  return (
    <section aria-labelledby="grade-dist-heading">
      <h2
        id="grade-dist-heading"
        className={`mb-1 ${sectionHeadingSm}`}
      >
        {tGD("heading")}
      </h2>
      <p className={`mb-3 ${mutedTextXs}`}>
        {tGD("description")}
      </p>

      <div className={cardPanel}>
        {distribution.total === 0 ? (
          <p className={mutedText}>
            {tGD("noData")}
          </p>
        ) : (
          <>
            <OverallBar distribution={distribution} />

            <div className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {subheading}
            </div>

            {hasTrendData ? (
              <div
                role="img"
                aria-label={`${tGD("heading")}: ${trend
                  .filter((p) => p.total > 0)
                  .map(
                    (p) =>
                      `${tGD("tooltipWeekOf", { weekStart: weekLabel(p.weekStart) })}: ${t("weeklyGradeCount", { count: p.total })}`,
                  )
                  .join(", ")}`}
              >
                <ResponsiveContainer width="100%" height={120}>
                  <BarChart
                    data={chartData}
                    margin={{ top: 4, right: 4, bottom: 0, left: -24 }}
                    barCategoryGap="20%"
                    barSize={14}
                  >
                    <XAxis
                      dataKey="weekLabel"
                      tick={{ fontSize: 10, fill: "currentColor" }}
                      className={chartTickText}
                      axisLine={false}
                      tickLine={false}
                      interval={2}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 10, fill: "currentColor" }}
                      className={chartTickText}
                      width={32}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "currentColor", fillOpacity: 0.06 }}
                      content={({ active, payload }) => (
                        <ChartTooltip active={active} payload={payload} />
                      )}
                    />
                    <Bar
                      dataKey="again"
                      stackId="grades"
                      fill={GRADE_COLOURS.again}
                      isAnimationActive={false}
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="hard"
                      stackId="grades"
                      fill={GRADE_COLOURS.hard}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="good"
                      stackId="grades"
                      fill={GRADE_COLOURS.good}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="easy"
                      stackId="grades"
                      fill={GRADE_COLOURS.easy}
                      isAnimationActive={false}
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className={`mt-2 ${mutedTextXs}`}>
                {tGD("weeklyHistoryBuilding")}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
