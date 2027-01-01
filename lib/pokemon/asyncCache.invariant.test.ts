import { describe, it, expect } from "vitest";
import { createAsyncCache } from "./asyncCache";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("createAsyncCache - single-flight, reset safety, and retry invariants (#2350)", () => {
  it("deduplicates concurrent callers on both failure and success and retries after failure (hard-fail)", async () => {
    let fetchCalls = 0;
    let resolveNext!: (v: string) => void;
    let rejectNext!: (e: Error) => void;

    const cache = createAsyncCache<string>(() => {
      fetchCalls += 1;
      return new Promise<string>((resolve, reject) => {
        resolveNext = resolve;
        rejectNext = reject;
      });
    });

    const p1 = cache.load();
    const p2 = cache.load();
    expect(p1).toBe(p2);
    await Promise.resolve();
    expect(fetchCalls).toBe(1);

    rejectNext(new Error("boom"));
    await expect(p1).rejects.toThrow("boom");
    await expect(p2).rejects.toThrow("boom");
    expect(cache.getIfLoaded()).toBeNull();

    const p3 = cache.load();
    const p4 = cache.load();
    expect(p3).toBe(p4);
    await Promise.resolve();
    expect(fetchCalls).toBe(2);

    resolveNext("recovered");
    expect(await p3).toBe("recovered");
    expect(await p4).toBe("recovered");
    expect(cache.getIfLoaded()).toBe("recovered");

    // Cached permanently once succeeded.
    expect(await cache.load()).toBe("recovered");
    expect(fetchCalls).toBe(2);
  });

  it("clears in-flight state after a synchronous loader throw so a subsequent retry succeeds (hard-fail and soft-fallback)", async () => {
    let hardCalls = 0;
    const hardCache = createAsyncCache<string>(() => {
      hardCalls += 1;
      if (hardCalls === 1) {
        throw new Error("sync boom");
      }
      return Promise.resolve("recovered-hard");
    });

    await expect(hardCache.load()).rejects.toThrow("sync boom");
    expect(hardCache.getIfLoaded()).toBeNull();
    expect(hardCalls).toBe(1);

    // Retry must invoke the loader again instead of returning the stuck rejection.
    expect(await hardCache.load()).toBe("recovered-hard");
    expect(hardCache.getIfLoaded()).toBe("recovered-hard");
    expect(hardCalls).toBe(2);

    let softCalls = 0;
    const softCache = createAsyncCache<string>(
      () => {
        softCalls += 1;
        if (softCalls === 1) {
          throw new Error("sync soft boom");
        }
        return Promise.resolve("recovered-soft");
      },
      { onError: () => "fallback" },
    );

    expect(await softCache.load()).toBe("fallback");
    expect(softCache.getIfLoaded()).toBeNull();
    expect(softCalls).toBe(1);

    expect(await softCache.load()).toBe("recovered-soft");
    expect(softCache.getIfLoaded()).toBe("recovered-soft");
    expect(softCalls).toBe(2);
  });

  it("ignores a stale in-flight resolution or rejection after reset() or prime()", async () => {
    let resolveFirst!: (v: string) => void;
    let resolveSecond!: (v: string) => void;
    let calls = 0;

    const cache = createAsyncCache<string>(() => {
      calls += 1;
      return new Promise<string>((resolve) => {
        if (calls === 1) resolveFirst = resolve;
        else resolveSecond = resolve;
      });
    });

    const first = cache.load();
    cache.reset();
    const second = cache.load();
    await Promise.resolve();
    expect(calls).toBe(2);

    // Stale first fetch resolves before second: must NOT populate cache or clear second inFlight.
    resolveFirst("stale");
    expect(await first).toBe("stale");
    expect(cache.getIfLoaded()).toBeNull();

    // Concurrent caller still joins `second` (no 3rd fetch).
    const third = cache.load();
    expect(third).toBe(second);
    expect(calls).toBe(2);

    resolveSecond("fresh");
    expect(await second).toBe("fresh");
    expect(cache.getIfLoaded()).toBe("fresh");

    cache.prime("primed");
    expect(cache.getIfLoaded()).toBe("primed");
    expect(await cache.load()).toBe("primed");
    expect(calls).toBe(2);
  });

  it("satisfies retry, deduplication, and cache-immutability invariants across 300 seeded runs", async () => {
    const SEEDS = 300;
    const STEPS_PER_SEED = 25;

    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const rand = mulberry32(seed);
      const softFallback = seed % 2 === 0;
      let failureMode: "none" | "async" | "sync" = "none";
      let fetchCalls = 0;
      let nextValue = 0;

      const cache = createAsyncCache<number>(
        () => {
          fetchCalls += 1;
          if (failureMode === "sync") throw new Error(`sync-fail-${fetchCalls}`);
          if (failureMode === "async") {
            return Promise.reject(new Error(`async-fail-${fetchCalls}`));
          }
          nextValue += 1;
          return Promise.resolve(nextValue);
        },
        softFallback ? { onError: () => -1 } : undefined,
      );

      let expectedCached: number | null = null;

      for (let step = 0; step < STEPS_PER_SEED; step += 1) {
        const roll = rand();
        const prevCalls = fetchCalls;

        if (roll < 0.2) {
          cache.reset();
          expectedCached = null;
          expect(cache.getIfLoaded()).toBeNull();
        } else if (roll < 0.3) {
          const val = 1000 + step;
          cache.prime(val);
          expectedCached = val;
          expect(cache.getIfLoaded()).toBe(val);
        } else {
          const failRoll = rand();
          failureMode = failRoll < 0.25 ? "sync" : failRoll < 0.5 ? "async" : "none";
          const shouldFail = failureMode !== "none";
          const concurrency = 1 + Math.floor(rand() * 3);

          if (expectedCached !== null) {
            const results = await Promise.all(
              Array.from({ length: concurrency }, () => cache.load()),
            );
            expect(fetchCalls).toBe(prevCalls);
            for (const r of results) expect(r).toBe(expectedCached);
          } else if (shouldFail) {
            if (softFallback) {
              const results = await Promise.all(
                Array.from({ length: concurrency }, () => cache.load()),
              );
              expect(fetchCalls).toBe(prevCalls + 1);
              for (const r of results) expect(r).toBe(-1);
              // Failed soft fallback must NEVER poison the cache.
              expect(cache.getIfLoaded()).toBeNull();
            } else {
              const settled = await Promise.allSettled(
                Array.from({ length: concurrency }, () => cache.load()),
              );
              expect(fetchCalls).toBe(prevCalls + 1);
              for (const r of settled) expect(r.status).toBe("rejected");
              // Failed hard load must NEVER poison the cache.
              expect(cache.getIfLoaded()).toBeNull();
            }
          } else {
            const results = await Promise.all(
              Array.from({ length: concurrency }, () => cache.load()),
            );
            expect(fetchCalls).toBe(prevCalls + 1);
            expectedCached = nextValue;
            for (const r of results) expect(r).toBe(expectedCached);
            expect(cache.getIfLoaded()).toBe(expectedCached);
          }
        }
      }
    }
  });
});
