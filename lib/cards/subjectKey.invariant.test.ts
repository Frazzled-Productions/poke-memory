import { describe, it, expect } from "vitest";
import {
  CARD_TYPES,
  Subject,
  appTypeToDbType,
  dbTypeToAppType,
  isValidCardType,
} from "@/lib/cards/subjectKey";
import { checkProperty } from "@/lib/testing/property";

const APP_CARD_TYPES = [
  "name",
  "reverse",
  "cry",
  "evolution",
  "reverse-evolution",
] as const;

describe("lib/cards/subjectKey invariants", () => {
  it("round-trips Subject.forSpecies and Subject.parseSpecies injectively across positive integers", () => {
    checkProperty(
      { iterations: 600, seed: 3001 },
      (rng) => ({
        a: rng.int(1, 1_000_000),
        b: rng.int(1, 1_000_000),
      }),
      ({ a, b }) => {
        const keyA = Subject.forSpecies(a);
        const keyB = Subject.forSpecies(b);
        expect(Subject.parseSpecies(keyA)).toBe(a);
        expect(Subject.parseSpecies(keyB)).toBe(b);
        expect(keyA === keyB).toBe(a === b);
      },
    );
  });

  it("round-trips Subject.forEdge and Subject.parseEdge injectively and preserves endpoint order", () => {
    checkProperty(
      { iterations: 600, seed: 3002 },
      (rng) => ({
        fromId: rng.int(1, 100_000),
        toId: rng.int(1, 100_000),
      }),
      ({ fromId, toId }) => {
        const key = Subject.forEdge(fromId, toId);
        expect(Subject.parseEdge(key)).toEqual({ fromId, toId });

        const reversed = Subject.forEdge(toId, fromId);
        expect(key === reversed).toBe(fromId === toId);
      },
    );
  });

  it("rejects non-positive, non-integer, and malformed species/edge keys", () => {
    checkProperty(
      { iterations: 500, seed: 3003 },
      (rng) => {
        const kind = rng.int(0, 4);
        let badNum: number;
        if (kind === 0) badNum = -rng.int(0, 5000);
        else if (kind === 1) badNum = rng.int(1, 500) + 0.25;
        else badNum = rng.pick([0, Number.NaN, Infinity, -Infinity] as const);

        const n = rng.int(1, 999);
        const badSpeciesKey = rng.pick([
          "",
          "0",
          `-${n}`,
          `0${n}`,
          ` ${n}`,
          `${n} `,
          `${n}.5`,
          `${n}>>>${n + 1}`,
          `abc${n}`,
        ]);
        const badEdgeKey = rng.pick([
          "",
          `${n}`,
          `${n}>>>`,
          `>>>${n}`,
          `0>>>${n}`,
          `${n}>>>0`,
          `0${n}>>>${n}`,
          `${n}>>>0${n}`,
          `${n}>>>${n}>>>${n}`,
          `${n} -> ${n + 1}`,
        ]);
        return { badNum, n, badSpeciesKey, badEdgeKey };
      },
      ({ badNum, n, badSpeciesKey, badEdgeKey }) => {
        expect(() => Subject.forSpecies(badNum)).toThrow();
        expect(() => Subject.forEdge(badNum, n)).toThrow();
        expect(() => Subject.forEdge(n, badNum)).toThrow();
        expect(() => Subject.parseSpecies(badSpeciesKey)).toThrow();
        expect(() => Subject.parseEdge(badEdgeKey)).toThrow();
      },
    );
  });

  it("maintains a bijection between app and DB card types and rejects unknown strings", () => {
    for (const appType of APP_CARD_TYPES) {
      const dbType = appTypeToDbType(appType);
      expect(isValidCardType(dbType)).toBe(true);
      expect(dbTypeToAppType(dbType)).toBe(appType);
    }

    const knownSet = new Set<string>(CARD_TYPES);
    checkProperty(
      { iterations: 500, seed: 3004 },
      (rng) => {
        const len = rng.int(0, 20);
        const chars = "abcdefghijklmnopqrstuvwxyz-_0123456789";
        let s = "";
        for (let i = 0; i < len; i++) s += chars[rng.int(0, chars.length - 1)];
        return knownSet.has(s) ? `${s}_x` : s;
      },
      (unknownType) => {
        expect(isValidCardType(unknownType)).toBe(false);
        expect(dbTypeToAppType(unknownType)).toBeNull();
      },
    );
  });
});
