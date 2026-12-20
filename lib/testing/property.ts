/**
 * Zero-dependency deterministic property-test helper for unit invariant suites.
 *
 * Uses a 32-bit Mulberry32 PRNG so every generated sequence is 100%
 * reproducible from its numeric seed across runs and platforms.
 */

export interface SeededRng {
  /** Deterministic float in [0, 1). */
  next(): number;
  /** Deterministic integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Deterministic boolean with probability `trueProb` (default 0.5). */
  bool(trueProb?: number): boolean;
  /** Deterministic element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

export interface PropertyOptions {
  /** Number of generated inputs to test (defaults to 500). */
  iterations?: number;
  /** 32-bit seed for the deterministic PRNG. */
  seed: number;
}

/** Creates a deterministic Mulberry32 PRNG handle. */
export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number =>
    min + Math.floor(next() * (max - min + 1));
  const bool = (trueProb = 0.5): boolean => next() < trueProb;
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new RangeError("pick: cannot choose from an empty array");
    return items[int(0, items.length - 1)];
  };
  return { next, int, bool, pick };
}

function formatInput(value: unknown): string {
  try {
    const json = JSON.stringify(value, (_k, v) =>
      typeof v === "number" && !Number.isFinite(v) ? String(v) : v,
    );
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

/**
 * Runs `prop(gen(rng))` for `iterations` (default 500) using a deterministic
 * Mulberry32 PRNG seeded with `seed`. Any falsy return or thrown error is
 * rethrown with the exact seed, 0-based iteration index, and generated input.
 */
export function checkProperty<T>(
  { iterations = 500, seed }: PropertyOptions,
  gen: (rng: SeededRng) => T,
  prop: (input: T) => boolean | void,
): void {
  const rng = createRng(seed);
  for (let iteration = 0; iteration < iterations; iteration++) {
    const input = gen(rng);
    let result: boolean | void;
    try {
      result = prop(input);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Property failed (seed=${seed}, iteration=${iteration}, input=${formatInput(input)}): ${detail}`,
        { cause: err },
      );
    }
    if (result === false) {
      throw new Error(
        `Property returned false (seed=${seed}, iteration=${iteration}, input=${formatInput(input)})`,
      );
    }
  }
}
