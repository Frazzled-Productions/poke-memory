import { describe, it, expect, vi } from "vitest";
import {
  findInFlightGradedKeys,
  isFurtherOn,
  isSyncSafe,
  mergeCloudIntoLocal,
  mergeCloudIntoLocalSilent,
  planSignedInRestore,
  toCloudRows,
  type CloudRow,
} from "@/lib/sync/cloud";
import {
  mergeLearnedLocales,
  mergeRemovedLocales,
} from "@/lib/sync/settings";
import { deepEqual } from "@/lib/settings/deepEqual";
import { compareSemver } from "@/lib/version/compare";
import { BACKUP_VERSION, isBackupFile } from "@/lib/backup/schema";
import { DEFAULT_LIMITS, type NameReviewCard } from "@/lib/review/session";
import {
  DEFAULT_SETTINGS,
  resolveActiveLocale,
  validateLearningLocales,
  validateOnboarding,
} from "@/lib/settings/persistence";
import { initialReviewState, type ReviewState } from "@/lib/srs/scheduler";
import { Subject } from "@/lib/cards/subjectKey";
import { addDaysToIsoDate } from "@/lib/utils/dates";
import { SUPPORTED_LOCALES, type AppLocale } from "@/i18n/locales";
import { checkProperty, type SeededRng } from "@/lib/testing/property";

const ANCHOR_DAY = "2026-06-15";

function randomCloudRow(rng: SeededRng, subjectKey = "25"): CloudRow {
  const hasReview = rng.bool(0.75);
  const firstSeen = hasReview
    ? addDaysToIsoDate(ANCHOR_DAY, rng.int(-30, 0))
    : rng.bool(0.3)
      ? addDaysToIsoDate(ANCHOR_DAY, rng.int(-10, 0))
      : null;
  const lastReview = hasReview
    ? addDaysToIsoDate(firstSeen!, rng.int(0, 15))
    : null;
  return {
    card_type: "name",
    subject_key: subjectKey,
    locale: "en",
    stability: 1 + rng.int(0, 40),
    difficulty: 1 + rng.int(0, 9),
    elapsed_days: rng.int(0, 20),
    scheduled_days: rng.int(0, 40),
    reps: rng.int(0, 10),
    lapses: rng.int(0, 4),
    fsrs_state: hasReview ? "review" : "new",
    due_date: addDaysToIsoDate(ANCHOR_DAY, rng.int(-5, 30)),
    last_review: lastReview,
    first_seen: firstSeen,
    hidden_since: null,
    seen_in_pasture: rng.bool(0.3),
  };
}

function makeNameCard(id: number, state: ReviewState): NameReviewCard {
  return {
    id,
    speciesId: id,
    isDefaultForm: true,
    formCategory: "default",
    formSlug: null,
    displayName: `Poke${id}`,
    name: `Poke${id}`,
    spriteUrl: `/sprites/${id}.png`,
    types: ["normal"],
    stats: { hp: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50 },
    flavorText: "",
    flavorTexts: undefined,
    evolutionChain: [],
    height: 10,
    weight: 100,
    baseExperience: 64,
    genus: null,
    generation: "generation-i",
    captureRate: 45,
    baseHappiness: 50,
    growthRate: null,
    habitat: null,
    genderRate: 4,
    isLegendary: false,
    isMythical: false,
    cryUrl: null,
    versionGroups: ["red-blue"],
    cardType: "name",
    subjectKey: Subject.forSpecies(id),
    locale: "en",
    state,
  };
}

function rowToState(row: CloudRow): ReviewState {
  return {
    ...initialReviewState(new Date(`${ANCHOR_DAY}T12:00:00Z`)),
    stability: row.stability,
    difficulty: row.difficulty,
    elapsedDays: row.elapsed_days,
    scheduledDays: row.scheduled_days,
    reps: row.reps,
    lapses: row.lapses,
    fsrsState: row.fsrs_state,
    dueDate: row.due_date,
    lastReview: row.last_review,
    firstSeen: row.first_seen,
    hiddenSince: row.hidden_since,
    seenInPasture: row.seen_in_pasture,
  };
}

function randomJsonValue(rng: SeededRng, depth = 0): unknown {
  if (depth >= 3) {
    return rng.pick([null, true, false, rng.int(-50, 50), `s${rng.int(0, 9)}`]);
  }
  const kind = rng.int(0, 5);
  if (kind <= 2) return rng.pick([null, true, false, rng.int(-100, 100), `v${rng.int(0, 9)}`]);
  if (kind === 3) {
    return Array.from({ length: rng.int(0, 4) }, () => randomJsonValue(rng, depth + 1));
  }
  const keys = ["alpha", "beta", "gamma", "delta", "epsilon"];
  const obj: Record<string, unknown> = {};
  const count = rng.int(0, keys.length);
  for (let i = 0; i < count; i++) {
    obj[rng.pick(keys)] = randomJsonValue(rng, depth + 1);
  }
  return obj;
}

function shuffleObjectKeys(rng: SeededRng, value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => shuffleObjectKeys(rng, item));
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    for (let i = entries.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [entries[i], entries[j]] = [entries[j], entries[i]];
    }
    const rebuilt: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      rebuilt[k] = shuffleObjectKeys(rng, v);
    }
    return rebuilt;
  }
  return value;
}

describe("lib/sync, deepEqual, semver, and backup invariants", () => {
  it("isFurtherOn is irreflexive, asymmetric, and transitive on cloud rows", () => {
    checkProperty(
      { iterations: 800, seed: 7001 },
      (rng) => ({
        a: randomCloudRow(rng),
        b: randomCloudRow(rng),
        c: randomCloudRow(rng),
      }),
      ({ a, b, c }) => {
        // Irreflexivity.
        expect(isFurtherOn(a, a)).toBe(false);

        // Asymmetry.
        const ab = isFurtherOn(a, b);
        const ba = isFurtherOn(b, a);
        if (ab) expect(ba).toBe(false);

        // Transitivity.
        const bc = isFurtherOn(b, c);
        if (ab && bc) {
          expect(isFurtherOn(a, c)).toBe(true);
        }
      },
    );
  });

  it("planSignedInRestore never schedules pre-reset or unreviewed cards to push and never regresses local state", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
    checkProperty(
      { iterations: 500, seed: 7002 },
      (rng) => {
        const ids = [1, 2, 3, 4, 5, 6];
        const backup = ids
          .filter(() => rng.bool(0.75))
          .map((id) => makeNameCard(id, rowToState(randomCloudRow(rng, String(id)))));
        const local = ids
          .filter(() => rng.bool(0.75))
          .map((id) => makeNameCard(id, rowToState(randomCloudRow(rng, String(id)))));
        const cloud = ids
          .filter(() => rng.bool(0.75))
          .map((id) => randomCloudRow(rng, String(id)));
        const lastResetAt = rng.bool(0.6)
          ? `${addDaysToIsoDate(ANCHOR_DAY, rng.int(-20, 10))}T12:00:00Z`
          : null;
        return { backup, local, cloud, lastResetAt };
      },
      ({ backup, local, cloud, lastResetAt }) => {
        const { cards, toPush } = planSignedInRestore(backup, local, cloud, lastResetAt);
        const resetDate = lastResetAt?.slice(0, 10) ?? null;

        // Result card keys are unique.
        const resultByKey = new Map(cards.map((c) => [`${c.cardType}:${c.subjectKey}:${c.locale ?? "en"}`, c]));
        expect(resultByKey.size).toBe(cards.length);

        // Every card scheduled to push is present in `cards`, has a lastReview,
        // and is never dated before the account's last reset.
        for (const pushed of toPush) {
          const key = `${pushed.cardType}:${pushed.subjectKey}:${pushed.locale ?? "en"}`;
          expect(resultByKey.get(key)).toBe(pushed);
          expect(pushed.state.lastReview).not.toBeNull();
          if (resetDate !== null) {
            expect(pushed.state.lastReview! >= resetDate).toBe(true);
            if (pushed.state.firstSeen !== null) {
              expect(pushed.state.firstSeen >= resetDate).toBe(true);
            }
          }
        }

        // Local cards already held are never regressed by the restore.
        const cloudById = new Map(cloud.map((r) => [r.subject_key, r]));
        for (const held of local) {
          const key = `${held.cardType}:${held.subjectKey}:${held.locale ?? "en"}`;
          const finalCard = resultByKey.get(key);
          expect(finalCard).toBeDefined();
          if (finalCard !== held) {
            // The only way `held` is replaced is by a backup card that is strictly further on.
            const finalRow = toCloudRows([finalCard!])[0];
            const heldRow = toCloudRows([held])[0];
            if (finalRow && heldRow) {
              expect(isFurtherOn(finalRow, heldRow)).toBe(true);
              const cloudRow = cloudById.get(held.subjectKey);
              if (cloudRow) expect(isFurtherOn(finalRow, cloudRow)).toBe(true);
            }
          }
        }
      },
    );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("toCloudRows skips only sync-unsafe cards and mergeCloudIntoLocal normalises unsafe cloud rows", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
    checkProperty(
      { iterations: 500, seed: 7003 },
      (rng) => {
        const cards = Array.from({ length: rng.int(1, 8) }, (_, idx) => {
          const id = idx + 1;
          const row = randomCloudRow(rng, String(id));
          return makeNameCard(id, rowToState(row));
        });
        const cloud = Array.from({ length: rng.int(0, 8) }, (_, idx) =>
          randomCloudRow(rng, String(idx + 1)),
        );
        return { cards, cloud };
      },
      ({ cards, cloud }) => {
        const projected = toCloudRows(cards);
        const expectedSafe = cards.filter(isSyncSafe);
        expect(projected.length).toBe(expectedSafe.length);
        for (const row of projected) {
          expect(row.first_seen !== null && row.last_review === null).toBe(false);
        }

        const merged = mergeCloudIntoLocal(cards, cloud);
        expect(merged.length).toBe(cards.length);
        // Any cloud row with first_seen set and last_review null is normalised on read.
        const cloudByKey = new Map(cloud.map((r) => [r.subject_key, r]));
        for (const card of merged) {
          const row = cloudByKey.get(card.subjectKey);
          if (row && row.first_seen !== null && row.last_review === null) {
            expect(card.state.firstSeen).toBeNull();
          }
        }
      },
    );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("mergeRemovedLocales and mergeLearnedLocales enforce English retention, deduplication, and tombstone subtraction", () => {
    const validSet = new Set<string>(SUPPORTED_LOCALES);
    const pool = [...SUPPORTED_LOCALES, "fr", "de", "xx-invalid"] as AppLocale[];

    checkProperty(
      { iterations: 500, seed: 7004 },
      (rng) => {
        const mkList = () =>
          rng.bool(0.15)
            ? null
            : Array.from({ length: rng.int(0, 6) }, () => rng.pick(pool));
        return {
          localEnrolled: mkList(),
          cloudEnrolled: mkList(),
          localRemoved: mkList(),
          cloudRemoved: mkList(),
        };
      },
      ({ localEnrolled, cloudEnrolled, localRemoved, cloudRemoved }) => {
        const removedAB = mergeRemovedLocales(localRemoved, cloudRemoved);
        const removedBA = mergeRemovedLocales(cloudRemoved, localRemoved);

        // "en" is never tombstoned; output is deduped and valid-only.
        expect(removedAB).not.toContain("en");
        expect(new Set(removedAB).size).toBe(removedAB.length);
        for (const loc of removedAB) expect(validSet.has(loc)).toBe(true);

        // Commutativity as sets and idempotence.
        expect(new Set(removedAB)).toEqual(new Set(removedBA));
        expect(mergeRemovedLocales(removedAB, removedAB)).toEqual(removedAB);

        const learned = mergeLearnedLocales(localEnrolled, cloudEnrolled, removedAB);
        // "en" is always present; no unknown or tombstoned locales survive.
        expect(learned).toContain("en");
        expect(new Set(learned).size).toBe(learned.length);
        const removedSet = new Set(removedAB);
        for (const loc of learned) {
          expect(validSet.has(loc)).toBe(true);
          expect(removedSet.has(loc)).toBe(false);
        }
      },
    );
  });

  it("deepEqual is reflexive, symmetric, and invariant to object key insertion order", () => {
    checkProperty(
      { iterations: 600, seed: 7005 },
      (rng) => {
        const a = randomJsonValue(rng);
        const shuffledA = shuffleObjectKeys(rng, a);
        const b = randomJsonValue(rng);
        return { a, shuffledA, b };
      },
      ({ a, shuffledA, b }) => {
        expect(deepEqual(a, a)).toBe(true);
        expect(deepEqual(a, shuffledA)).toBe(true);
        expect(deepEqual(shuffledA, a)).toBe(true);
        expect(deepEqual(a, b)).toBe(deepEqual(b, a));
      },
    );
  });

  it("compareSemver defines a total order on valid X.Y.Z versions", () => {
    checkProperty(
      { iterations: 600, seed: 7006 },
      (rng) => {
        const mkVer = () => `${rng.int(0, 5)}.${rng.int(0, 15)}.${rng.int(0, 30)}`;
        return { a: mkVer(), b: mkVer(), c: mkVer() };
      },
      ({ a, b, c }) => {
        expect(compareSemver(a, a)).toBe(0);
        const ab = compareSemver(a, b);
        const ba = compareSemver(b, a);
        expect(ab).toBe(-ba === 0 ? 0 : -ba);

        const bc = compareSemver(b, c);
        const ac = compareSemver(a, c);
        if (ab <= 0 && bc <= 0) expect(ac).toBeLessThanOrEqual(0);
        if (ab >= 0 && bc >= 0) expect(ac).toBeGreaterThanOrEqual(0);
      },
    );
  });

  it("isBackupFile accepts valid JSON round-tripped backups and safely rejects arbitrary corrupt shapes", () => {
    checkProperty(
      { iterations: 500, seed: 7007 },
      (rng) => {
        const cardCount = rng.int(0, 5);
        const cards = Array.from({ length: cardCount }, (_, i) =>
          makeNameCard(i + 1, rowToState(randomCloudRow(rng, String(i + 1)))),
        );
        const validBackup = {
          version: BACKUP_VERSION,
          exportedAt: `${ANCHOR_DAY}T12:00:00.000Z`,
          cards,
          limits: DEFAULT_LIMITS,
          settings: DEFAULT_SETTINGS,
        };
        const corruptKind = rng.int(0, 5);
        let corrupt: unknown;
        if (corruptKind === 0) corrupt = { ...validBackup, version: rng.int(2, 99) };
        else if (corruptKind === 1) corrupt = { ...validBackup, exportedAt: 12345 };
        else if (corruptKind === 2) corrupt = { ...validBackup, cards: [null] };
        else if (corruptKind === 3) corrupt = { ...validBackup, limits: {} };
        else if (corruptKind === 4) corrupt = { ...validBackup, settings: { masteryRepetitions: "bad" } };
        else corrupt = rng.pick([null, undefined, "string", 42, []]);
        return { validBackup, corrupt };
      },
      ({ validBackup, corrupt }) => {
        const roundTripped = JSON.parse(JSON.stringify(validBackup)) as unknown;
        expect(isBackupFile(roundTripped)).toBe(true);
        expect(isBackupFile(corrupt)).toBe(false);
      },
    );
  });

  it("validateOnboarding and resolveActiveLocale never throw, coerce strictly, and are idempotent", () => {
    const weirdValues = [true, false, "true", 1, 0, -3, 2.5, Number.NaN, null, undefined, {}, []] as const;
    const localeCandidates = [...SUPPORTED_LOCALES, "fr", "", null, undefined, 42] as const;

    checkProperty(
      { iterations: 500, seed: 7008 },
      (rng) => {
        const rawOnboarding = rng.bool(0.2)
          ? rng.pick([null, undefined, "bad", 42, []])
          : {
              firstVisitOnboardingDismissed: rng.pick(weirdValues),
              statsHintDismissed: rng.pick(weirdValues),
              scopeEverOpened: rng.pick(weirdValues),
              practiceSessionsCount: rng.pick([0, 1, 5, -1, 1.5, Number.NaN, "3", null]),
              slowSpriteLoadCount: rng.pick([0, 2, 10, -2, 0.5, Infinity, "1", undefined]),
              pastureLongPressHintDismissed: rng.pick(weirdValues),
              masteryBlockersNudgeDismissed: rng.pick(weirdValues),
            };
        const rawEnrolled = Array.from({ length: rng.int(0, 5) }, () => rng.pick(localeCandidates));
        const stored = rng.pick(localeCandidates);
        const legacy = rng.bool(0.5) ? rng.pick(SUPPORTED_LOCALES) : null;
        return { rawOnboarding, rawEnrolled, stored, legacy };
      },
      ({ rawOnboarding, rawEnrolled, stored, legacy }) => {
        const onboard = validateOnboarding(rawOnboarding);
        expect(Number.isInteger(onboard.practiceSessionsCount)).toBe(true);
        expect(onboard.practiceSessionsCount).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(onboard.slowSpriteLoadCount)).toBe(true);
        expect(onboard.slowSpriteLoadCount).toBeGreaterThanOrEqual(0);
        // Every boolean flag is strictly boolean, and validation is idempotent.
        for (const [k, v] of Object.entries(onboard)) {
          if (k === "practiceSessionsCount" || k === "slowSpriteLoadCount") {
            expect(typeof v).toBe("number");
          } else {
            expect(typeof v).toBe("boolean");
          }
        }
        expect(validateOnboarding(onboard)).toEqual(onboard);

        const enrolled = validateLearningLocales(rawEnrolled);
        const resolved = resolveActiveLocale(stored, legacy, enrolled);
        expect(enrolled).toContain(resolved);
      },
    );
  });

  it("findInFlightGradedKeys and mergeCloudIntoLocalSilent preserve every in-flight local grade while converging untouched cards across seeded interleavings", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      checkProperty(
        { iterations: 500, seed: 7009 },
        (rng) => {
          const ids = [1, 2, 3, 4, 5, 6];
          const locales: AppLocale[] = ["en", "ja", "zh-Hans"];
          const lastPullAt = rng.bool(0.75)
            ? `${addDaysToIsoDate(ANCHOR_DAY, rng.int(-3, 1))}T${String(rng.int(0, 23)).padStart(2, "0")}:05:00.000Z`
            : null;
          const startEmpty = rng.bool(0.2);

          const beforeCards: NameReviewCard[] = [];
          const afterCards: NameReviewCard[] = [];
          const gradedKeys = new Set<string>();
          const cloud: CloudRow[] = [];

          for (const id of ids) {
            const loc = rng.pick(locales);
            const syncKey = `name:${id}:${loc}`;
            const baseState = rng.bool(0.5)
              ? rowToState(randomCloudRow(rng, String(id)))
              : initialReviewState(new Date(`${ANCHOR_DAY}T12:00:00Z`));
            const beforeCard: NameReviewCard = {
              ...makeNameCard(id, baseState),
              locale: loc,
            };

            if (!startEmpty) {
              beforeCards.push(beforeCard);
            }

            const action = rng.int(0, 4);
            if (action === 0) {
              // Graded graduated card during pull (including clock-skewed date).
              const gradeDay = addDaysToIsoDate(ANCHOR_DAY, rng.pick([-2, -1, 0]));
              const nextState: ReviewState = {
                ...baseState,
                reps: baseState.reps + 1,
                stability: baseState.stability + 4,
                scheduledDays: baseState.scheduledDays + 4,
                fsrsState: "review",
                firstSeen: baseState.firstSeen ?? gradeDay,
                lastReview: gradeDay,
                dueDate: addDaysToIsoDate(gradeDay, 7),
              };
              afterCards.push({ ...beforeCard, state: nextState });
              gradedKeys.add(syncKey);
            } else if (action === 1) {
              // In-step learning touch during pull (firstSeen set, lastReview unchanged/null).
              const gradeDay = addDaysToIsoDate(ANCHOR_DAY, rng.pick([-1, 0]));
              const nextState: ReviewState = {
                ...baseState,
                firstSeen: baseState.firstSeen ?? gradeDay,
                learningStep: (baseState.learningStep ?? -1) + 1,
                stepStartedAt: Date.parse(`${gradeDay}T12:00:00Z`),
              };
              afterCards.push({ ...beforeCard, state: nextState });
              gradedKeys.add(syncKey);
            } else if (action === 2) {
              // Non-grade filter snooze mutation only (must NOT block cloud updates).
              const nextState: ReviewState = {
                ...baseState,
                hiddenSince: ANCHOR_DAY,
                dueDate: addDaysToIsoDate(ANCHOR_DAY, 10),
              };
              afterCards.push({ ...beforeCard, state: nextState });
              if (startEmpty && (nextState.lastReview !== null || nextState.firstSeen !== null)) {
                gradedKeys.add(syncKey);
              }
            } else {
              // Untouched card.
              afterCards.push(beforeCard);
              if (startEmpty && (baseState.lastReview !== null || baseState.firstSeen !== null)) {
                gradedKeys.add(syncKey);
              }
            }

            if (rng.bool(0.75)) {
              const row = randomCloudRow(rng, String(id));
              cloud.push({
                ...row,
                locale: loc,
                updated_at: `${addDaysToIsoDate(ANCHOR_DAY, rng.int(-4, 1))}T${String(rng.int(0, 23)).padStart(2, "0")}:30:00.000Z`,
              });
            }
          }

          return {
            before: startEmpty ? null : beforeCards,
            after: afterCards,
            gradedKeys,
            cloud,
            lastPullAt,
          };
        },
        ({ before, after, gradedKeys, cloud, lastPullAt }) => {
          const protectedKeys = findInFlightGradedKeys(before, after);

          // Every in-flight graded key MUST be protected; untouched/snooze-only cards MUST NOT.
          expect(protectedKeys).toEqual(gradedKeys);

          const merged = mergeCloudIntoLocalSilent(
            after,
            cloud,
            lastPullAt,
            undefined,
            undefined,
            new Date(`${ANCHOR_DAY}T12:00:00Z`),
            protectedKeys,
          );
          expect(merged).toHaveLength(after.length);

          const cloudByKey = new Map(
            cloud.map((r) => [`${r.card_type}:${r.subject_key}:${r.locale ?? "en"}`, r]),
          );

          for (let i = 0; i < after.length; i++) {
            const localCard = after[i];
            const outCard = merged[i];
            const key = `name:${localCard.subjectKey}:${localCard.locale ?? "en"}`;
            const row = cloudByKey.get(key);

            if (gradedKeys.has(key)) {
              // In-flight local grade is unconditionally preserved verbatim.
              expect(outCard).toBe(localCard);
              continue;
            }

            if (!row) {
              expect(outCard).toBe(localCard);
            } else if (lastPullAt === null) {
              if (localCard.state.lastReview !== null || localCard.state.firstSeen !== null) {
                expect(outCard).toBe(localCard);
              } else if (row.first_seen !== null && row.last_review === null) {
                expect(outCard.state.firstSeen).toBeNull();
              } else {
                expect(outCard.state.reps).toBe(row.reps);
              }
            } else {
              const pullDate = lastPullAt.slice(0, 10);
              const gradedOnOrAfterPull =
                localCard.state.lastReview !== null && localCard.state.lastReview >= pullDate;
              const cloudNewer =
                !row.updated_at || Date.parse(row.updated_at) > Date.parse(lastPullAt);
              if (gradedOnOrAfterPull || !cloudNewer) {
                expect(outCard).toBe(localCard);
              } else if (row.first_seen !== null && row.last_review === null) {
                expect(outCard.state.firstSeen).toBeNull();
              } else {
                expect(outCard.state.reps).toBe(row.reps);
              }
            }
          }
        },
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
