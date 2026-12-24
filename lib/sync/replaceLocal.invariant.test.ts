/**
 * Two devices and one account, driven by random orders of Keep local, Keep cloud,
 * Restore from cloud, a backup file moved between devices, ordinary edits and
 * failed saves (#2353, #2317, #2459). Real persistence; only the network is a
 * plain object.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUPPORTED_LOCALES } from "@/i18n/locales";
import { applyBackup, type ValidatedBackup } from "@/lib/backup/io";
import { __resetForTests, idbDelete, isIdbAvailable } from "@/lib/idb/db";
import { SEED_POKEMON } from "@/lib/pokemon/seed";
import { loadSession, saveSession, STORAGE_KEY } from "@/lib/review/persistence";
import { buildSession, DEFAULT_LIMITS, type ReviewableCard } from "@/lib/review/session";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type UserSettings } from "@/lib/settings/persistence";
import { KEY_SETTINGS } from "@/lib/storage/keys";
import { loadStreakData, saveStreakData } from "@/lib/streak/persistence";
import { toCloudRows } from "@/lib/sync/cloud";
import { loadSyncStatus } from "@/lib/sync/persistence";
import { replaceLocalWithCloud, settingsForKeepLocal, type CloudCopy } from "@/lib/sync/replaceLocal";
import { createRng, type SeededRng } from "@/lib/testing/property";

const SEED = { seedPokemon: SEED_POKEMON.slice(0, 2), seedEvolutionCards: [] };
const SEEDS = Array.from({ length: 60 }, (_, i) => 2353_000 + i);
const DEVICE_KEYS = ["appVisitCount", "activePokemonNameLocale"] as const;

class MemoryStorage {
  data = new Map<string, string>();
  failKeys = new Set<string>();
  get length() {
    return this.data.size;
  }
  key = (i: number) => [...this.data.keys()][i] ?? null;
  getItem = (k: string) => this.data.get(k) ?? null;
  removeItem = (k: string) => void this.data.delete(k);
  clear = () => this.data.clear();
  setItem = (k: string, v: string) => {
    if (this.failKeys.has(k)) throw new DOMException("full", "QuotaExceededError");
    this.data.set(k, v);
  };
}

type Device = { storage: MemoryStorage; session: { cards: ReviewableCard[] } | null };

/** Makes `device` the one the app runs on, as a fresh page load would find it. */
async function open(device: Device) {
  await __resetForTests();
  vi.stubGlobal("window", {
    localStorage: device.storage,
    dispatchEvent: () => true,
  });
  await idbDelete(STORAGE_KEY);
  if (device.session) await saveSession({ cards: device.session.cards, limits: DEFAULT_LIMITS });
}

async function close(device: Device) {
  await __resetForTests();
  device.session = await loadSession();
}

/** What the open page reads now, with no reload: a failed restore keeps the page open. */
async function snapshot() {
  return JSON.stringify({
    cards: (await loadSession())?.cards ?? null,
    settings: loadSettings(),
    streak: loadStreakData(),
    status: loadSyncStatus(),
  });
}

function randomSettings(rng: SeededRng): UserSettings {
  const others = SUPPORTED_LOCALES.filter((l) => l !== "en");
  const learned = others.filter(() => rng.bool(0.4));
  const learningLocales = ["en" as const, ...learned];
  return {
    ...DEFAULT_SETTINGS,
    maxNewPerDay: rng.int(1, 50),
    learningLocales,
    removedLocales: others.filter((l) => !learned.includes(l) && rng.bool(0.4)),
    appVisitCount: rng.int(0, 1_000_000),
    activePokemonNameLocale: rng.pick(learningLocales),
  };
}

function randomCards(rng: SeededRng, settings: UserSettings): ReviewableCard[] {
  return settings.learningLocales.flatMap((locale) =>
    buildSession(SEED.seedPokemon, [], new Date("2026-05-01"), { locale }).map((c) => ({
      ...c,
      state: { ...c.state, reps: rng.int(1, 9), firstSeen: "2026-05-01", lastReview: "2026-05-20" },
    })),
  );
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await __resetForTests();
});

const seen = { failed: 0, restored: 0, keptCloud: 0, keptLocal: 0 };

describe("replacing local data", () => {
  it.each(SEEDS)("device-only settings never cross and a failed save changes nothing (seed %i)", async (seed) => {
    const rng = createRng(seed);
    const devices: Device[] = [
      { storage: new MemoryStorage(), session: null },
      { storage: new MemoryStorage(), session: null },
    ];
    let backup: ValidatedBackup | null = null;

    // An older version of the app may have pushed another device's keys.
    const legacy = randomSettings(rng);
    const cloud: CloudCopy = {
      rows: toCloudRows(randomCards(rng, legacy)).map((r) => ({ ...r, updated_at: "2026-05-20T00:00:00Z" })),
      settings: legacy,
      settingsUpdatedAt: "2026-05-20T00:00:00Z",
      prefs: null,
      streak: ["2026-05-20"],
      gradeLog: null,
    };

    for (const device of devices) {
      await open(device);
      const settings = randomSettings(rng);
      saveSettings(settings);
      saveStreakData([`2026-05-${rng.int(10, 28)}`]);
      await saveSession({ cards: randomCards(rng, settings), limits: DEFAULT_LIMITS });
      await close(device);
    }

    for (let step = 0; step < 14; step++) {
      const device = rng.pick(devices);
      await open(device);
      const own = loadSettings();
      const op = rng.pick(["edit", "export", "keepLocal", "keepCloud", "restoreFile"] as const);

      if (op === "edit") {
        saveSettings({ ...own, ...randomSettings(rng) });
      } else if (op === "export") {
        backup = {
          cards: (await loadSession())!.cards,
          limits: DEFAULT_LIMITS,
          settings: own,
        };
      } else if (op === "keepLocal") {
        const before = await snapshot();
        const patch = settingsForKeepLocal(own, rng.bool(0.8) ? cloud.settings : null);
        for (const key of DEVICE_KEYS) expect(patch).not.toHaveProperty(key);
        // Never pushes a removal of a language this device is learning.
        for (const l of own.learningLocales) expect(patch.removedLocales ?? []).not.toContain(l);
        if (rng.bool(0.8)) cloud.settings = { ...cloud.settings, ...patch } as UserSettings;
        expect(await snapshot()).toBe(before);
        seen.keptLocal++;
      } else if (op === "keepCloud" || backup !== null) {
        const before = await snapshot();
        const cloudBefore = JSON.stringify(cloud);
        const failure = rng.pick(["none", "none", "cards", "fallback", "settings"] as const);
        let restorePut = () => {};
        if (failure === "cards" || failure === "fallback") {
          const real = IDBObjectStore.prototype.put;
          let failed = false;
          const spy = vi.spyOn(IDBObjectStore.prototype, "put");
          restorePut = () => spy.mockRestore();
          spy.mockImplementation(function (this: IDBObjectStore, v, k) {
            if (k === STORAGE_KEY && !failed) {
              failed = true;
              throw new DOMException("full", "QuotaExceededError");
            }
            return real.call(this, v, k);
          });
        }
        if (failure === "cards") device.storage.failKeys.add(STORAGE_KEY);
        if (failure === "settings") device.storage.failKeys.add(KEY_SETTINGS);

        const result =
          op === "keepCloud"
            ? await replaceLocalWithCloud(cloud, SEED, "user-1")
            : await applyBackup(backup!);

        device.storage.failKeys.clear();
        restorePut();
        expect(result.ok).toBe(failure === "none");
        expect(JSON.stringify(cloud)).toBe(cloudBefore);

        if (failure !== "none") {
          expect(await snapshot()).toBe(before);
          // The player carries on without a reload: a grade, or another try.
          if (rng.bool()) {
            const { cards, limits } = (await loadSession())!;
            const reps = 100 + step;
            cards[0].state = { ...cards[0].state, reps };
            expect(await saveSession({ cards, limits })).toEqual({ ok: true });
            await __resetForTests();
            expect((await loadSession())!.cards[0].state.reps).toBe(reps);
          } else if (op === "restoreFile") {
            expect(await applyBackup(backup!)).toEqual({ ok: true });
            await __resetForTests();
            expect((await loadSession())!.cards).toEqual(backup!.cards);
            expect(loadSettings().maxNewPerDay).toBe(backup!.settings.maxNewPerDay);
          } else {
            await __resetForTests();
            expect(await snapshot()).toBe(before);
          }
          seen.failed++;
        } else {
          const now = loadSettings();
          const source = op === "keepCloud" ? cloud.settings! : backup!.settings;
          expect(now.maxNewPerDay).toBe(source.maxNewPerDay);
          for (const l of source.learningLocales) expect(now.learningLocales).toContain(l);
          expect(now.appVisitCount).toBe(own.appVisitCount);
          expect(now.activePokemonNameLocale).toBe(
            now.learningLocales.includes(own.activePokemonNameLocale) ? own.activePokemonNameLocale : "en",
          );
          expect(now.pokemonNameLocale).toBe(now.activePokemonNameLocale);
          if (op === "keepCloud") {
            // Every row the cloud holds is on the device, whatever its language.
            const cards = (await loadSession())!.cards;
            const held = new Set(cards.map((c) => `${c.cardType}:${c.subjectKey}:${c.locale}:${c.state.reps}`));
            for (const r of cloud.rows) {
              expect(held).toContain(`${r.card_type}:${r.subject_key}:${r.locale}:${r.reps}`);
            }
            seen.keptCloud++;
          } else {
            seen.restored++;
          }
        }
      }
      await close(device);
    }
  });

  it("reached every kind of step", () => {
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(30);
  });
});

describe("a guest restore in a tab that already fell back to localStorage", () => {
  // #2236: one failed grade save turns IndexedDB off until the next page load.
  async function tabInFallback() {
    const device: Device = { storage: new MemoryStorage(), session: null };
    await open(device);
    const rng = createRng(7);
    saveSettings({ ...DEFAULT_SETTINGS, maxNewPerDay: 22 });
    const cards = randomCards(rng, DEFAULT_SETTINGS);
    await saveSession({ cards, limits: DEFAULT_LIMITS });
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await saveSession({ cards, limits: DEFAULT_LIMITS });
    spy.mockRestore();
    expect(isIdbAvailable()).toBe(false);
    return randomCards(rng, DEFAULT_SETTINGS);
  }

  it("still holds after the reload that follows", async () => {
    const cards = await tabInFallback();
    const settings = { ...DEFAULT_SETTINGS, maxNewPerDay: 7 };
    expect(await applyBackup({ cards, limits: DEFAULT_LIMITS, settings })).toEqual({ ok: true });

    const reps = async () => (await loadSession())!.cards.map((c) => c.state.reps);
    expect(await reps()).toEqual(cards.map((c) => c.state.reps));
    await __resetForTests();
    expect(await reps()).toEqual(cards.map((c) => c.state.reps));
    expect(loadSettings().maxNewPerDay).toBe(7);
  });

  it("changes nothing if IndexedDB refuses it too", async () => {
    const cards = await tabInFallback();
    const before = await snapshot();
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const result = await applyBackup({ cards, limits: DEFAULT_LIMITS, settings: DEFAULT_SETTINGS });
    spy.mockRestore();
    expect(result.ok).toBe(false);
    expect(await snapshot()).toBe(before);
  });
});

describe("a browser with no IndexedDB", () => {
  async function restore(failKey?: string) {
    const device: Device = { storage: new MemoryStorage(), session: null };
    await open(device);
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    await __resetForTests();
    saveSettings({ ...DEFAULT_SETTINGS, maxNewPerDay: 22 });
    await saveSession({ cards: randomCards(createRng(3), DEFAULT_SETTINGS), limits: DEFAULT_LIMITS });
    const before = await snapshot();
    const cards = randomCards(createRng(4), DEFAULT_SETTINGS);
    if (failKey) device.storage.failKeys.add(failKey);
    const settings = { ...DEFAULT_SETTINGS, maxNewPerDay: 7 };
    const result = await applyBackup({ cards, limits: DEFAULT_LIMITS, settings });
    await __resetForTests();
    return { ok: result.ok, cards, before };
  }

  it("restores into localStorage", async () => {
    const { ok, cards } = await restore();
    expect(ok).toBe(true);
    expect((await loadSession())!.cards.map((c) => c.state.reps)).toEqual(cards.map((c) => c.state.reps));
    expect(loadSettings().maxNewPerDay).toBe(7);
  });

  it("changes nothing when localStorage is full", async () => {
    const { ok, before } = await restore(STORAGE_KEY);
    expect(ok).toBe(false);
    expect(await snapshot()).toBe(before);
  });
});

describe("settingsForKeepLocal", () => {
  it("leaves the languages for the next pull to merge when the cloud's copy is unknown", () => {
    const patch = settingsForKeepLocal(DEFAULT_SETTINGS, null);
    expect(patch).not.toHaveProperty("learningLocales");
    expect(patch).not.toHaveProperty("removedLocales");
    expect(patch.maxNewPerDay).toBe(DEFAULT_SETTINGS.maxNewPerDay);
  });
});

describe("older copies", () => {
  it("keeps the language of a copy from before several could be learned", async () => {
    const device: Device = { storage: new MemoryStorage(), session: null };
    await open(device);
    saveSettings(DEFAULT_SETTINGS);
    const { learningLocales: _l, removedLocales: _r, activePokemonNameLocale: _a, ...old } = DEFAULT_SETTINGS;
    const settings = { ...old, pokemonNameLocale: "ja" } as UserSettings;

    expect(await applyBackup({ cards: [], limits: DEFAULT_LIMITS, settings })).toEqual({ ok: true });
    expect(loadSettings().learningLocales).toEqual(["en", "ja"]);

    saveSettings(DEFAULT_SETTINGS);
    await replaceLocalWithCloud(
      { rows: [], settings, settingsUpdatedAt: null, prefs: null, streak: null, gradeLog: null },
      SEED,
    );
    expect(loadSettings().learningLocales).toEqual(["en", "ja"]);
  });

  it("leaves a device with no session as it was when the settings cannot be saved", async () => {
    const device: Device = { storage: new MemoryStorage(), session: null };
    await open(device);
    device.storage.failKeys.add(KEY_SETTINGS);
    const cards = randomCards(createRng(1), DEFAULT_SETTINGS);
    const result = await applyBackup({ cards, limits: DEFAULT_LIMITS, settings: DEFAULT_SETTINGS });
    expect(result.ok).toBe(false);
    await __resetForTests();
    expect(await loadSession()).toBeNull();
  });
});
