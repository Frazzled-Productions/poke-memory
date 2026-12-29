import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSqliteD1, createTestUser, type SqliteD1 } from "@/lib/db/testing/sqliteD1";
import { createGatewayTestClient } from "@/lib/db/testing/gatewayClient";
import { pullSession, pushCardBatch, pushSingleCard } from "@/lib/sync/cloud";
import { pullGradeLog, pushGradeLog } from "@/lib/sync/gradeLog";
import { pullUserSettingsRow, pushRegionalPrefs, pushSettings } from "@/lib/sync/settings";
import type { ReviewableCard } from "@/lib/review/session";

function makeCard(id: number, overrides: Partial<ReviewableCard["state"]> = {}): ReviewableCard {
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Pokemon ${id}`,
    cardType: "name",
    subjectKey: String(id),
    locale: "en",
    name: `pokemon-${id}`,
    spriteUrl: "",
    types: ["normal"],
    stats: { hp: 1, attack: 1, defense: 1, specialAttack: 1, specialDefense: 1, speed: 1 },
    flavorText: "",
    flavorTexts: [""],
    evolutionChain: [],
    height: 1,
    weight: 1,
    baseExperience: 1,
    genus: "",
    generation: "generation-i",
    captureRate: null,
    baseHappiness: null,
    growthRate: null,
    habitat: null,
    genderRate: null,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    state: {
      stability: 2,
      difficulty: 4,
      elapsedDays: 1,
      scheduledDays: 3,
      reps: 2,
      lapses: 0,
      fsrsState: "review",
      dueDate: "2026-05-15",
      lastReview: "2026-05-12",
      firstSeen: "2026-05-10",
      learningStep: null,
      stepStartedAt: null,
      hiddenSince: null,
      seenInPasture: false,
      ...overrides,
    },
  };
}

describe("D1 migration 0005 performance indexes and incremental/batched sync", () => {
  let d1: SqliteD1;
  let userId: string;

  beforeEach(() => {
    d1 = createSqliteD1();
    userId = createTestUser(d1);
  });

  afterEach(() => {
    d1.close();
  });

  it("creates card_reviews_user_due and card_reviews_user_updated indexes used by SQLite query planner", () => {
    const indexes = d1.sqlite
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'card_reviews'",
      )
      .all() as Array<{ name: string; sql: string | null }>;

    const names = indexes.map((i) => i.name);
    expect(names).toContain("card_reviews_user_due");
    expect(names).toContain("card_reviews_user_updated");

    const duePlan = d1.sqlite
      .prepare(
        "EXPLAIN QUERY PLAN SELECT subject_key FROM card_reviews WHERE user_id = ? AND hidden_since IS NULL AND due_date <= ?",
      )
      .all(userId, "2026-05-15") as Array<{ detail: string }>;
    expect(duePlan.map((p) => p.detail).join(" ")).toContain("card_reviews_user_due");

    const updatedPlan = d1.sqlite
      .prepare(
        "EXPLAIN QUERY PLAN SELECT subject_key FROM card_reviews WHERE user_id = ? AND updated_at > ?",
      )
      .all(userId, "2026-05-12T00:00:00.000Z") as Array<{ detail: string }>;
    expect(updatedPlan.map((p) => p.detail).join(" ")).toContain("card_reviews_user_updated");
  });

  it("supports incremental pullSession(sinceUpdatedAt) and pullGradeLog(sinceOccurredAt)", async () => {
    const client = createGatewayTestClient(d1, userId);

    const card1 = makeCard(1);
    const card2 = makeCard(2);
    expect(await pushSingleCard(client, userId, card1)).toBe("ok");
    // Stamp card1's updated_at earlier so card2 is strictly newer.
    d1.sqlite
      .prepare("UPDATE card_reviews SET updated_at = ? WHERE user_id = ? AND subject_key = ?")
      .run("2026-05-10T00:00:00.000Z", userId, "1");
    expect(await pushSingleCard(client, userId, card2)).toBe("ok");

    const incrementalCards = await pullSession(client, userId, {
      sinceUpdatedAt: "2026-05-11T00:00:00.000Z",
    });
    expect(incrementalCards).toHaveLength(1);
    expect(incrementalCards![0].subject_key).toBe("2");

    expect(
      await pushGradeLog(client, userId, [
        { date: "2026-05-10", grade: 4, cardType: "name", occurredAt: 1000, subjectKey: "1" },
        { date: "2026-05-12", grade: 5, cardType: "name", occurredAt: 2000, subjectKey: "2" },
      ]),
    ).toBe(true);

    const incrementalLog = await pullGradeLog(client, userId, { sinceOccurredAt: 1500 });
    expect(incrementalLog).toHaveLength(1);
    expect(incrementalLog![0].occurredAt).toBe(2000);
  });

  it("folds regional prefs into pullUserSettingsRow in a single query", async () => {
    const client = createGatewayTestClient(d1, userId);
    expect(await pushSettings(client, userId, { dailyNewName: 15 } as never)).toBe(true);
    expect(
      await pushRegionalPrefs(client, userId, {
        timezone: "Europe/London",
        dateFormat: "dmy",
        pushNotificationHour: 9,
      }),
    ).toBe(true);

    const row = await pullUserSettingsRow(client, userId);
    expect(row).not.toBeNull();
    expect(row!.regionalPrefs).toEqual({
      timezone: "Europe/London",
      dateFormat: "dmy",
      pushNotificationHour: 9,
    });
  });

  it("batches multi-card upserts in pushCardBatch and falls back per row on 23514 regression", async () => {
    const client = createGatewayTestClient(d1, userId);

    // Seed card 1 with reps=5 in D1 so a stale reps=1 upsert trips 23514.
    expect(await pushSingleCard(client, userId, makeCard(1, { reps: 5 }))).toBe("ok");

    const staleCard1 = makeCard(1, { reps: 1 });
    const freshCard2 = makeCard(2, { reps: 2 });
    const freshCard3 = makeCard(3, { reps: 3 });

    const results = await pushCardBatch(client, userId, [staleCard1, freshCard2, freshCard3]);
    expect(results.map((r) => [r.card.id, r.result])).toEqual([
      [1, "rejected"],
      [2, "ok"],
      [3, "ok"],
    ]);

    // Verify freshCard2 and freshCard3 landed while card 1 kept reps=5.
    const all = await pullSession(client, userId);
    const byKey = new Map((all ?? []).map((r) => [r.subject_key, r]));
    expect(byKey.get("1")?.reps).toBe(5);
    expect(byKey.get("2")?.reps).toBe(2);
    expect(byKey.get("3")?.reps).toBe(3);
  });

  it("chunks pushCardBatch queues larger than the 500-row gateway limit into <= 200-row batches", async () => {
    const client = createGatewayTestClient(d1, userId);
    const largeBatch = Array.from({ length: 520 }, (_, i) => makeCard(i + 1, { reps: 1 }));

    const results = await pushCardBatch(client, userId, largeBatch);
    expect(results).toHaveLength(520);
    expect(results.every((r) => r.result === "ok")).toBe(true);

    const all = await pullSession(client, userId);
    expect(all).toHaveLength(520);
  });
});
