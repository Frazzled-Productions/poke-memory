/**
 * End-to-end Settings export integration tests against real fake-indexeddb,
 * real lib/idb/db, real lib/review/persistence, and real lib/backup/io (#2474).
 *
 * Verifies that a present non-string object record in IndexedDB with absent
 * localStorage triggers no download and surfaces the translated export error
 * alert, while a genuinely fresh device still exports cleanly.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { renderWithIntl, screen, waitFor } from "@/components/test-utils/renderWithIntl";
import SettingsPage from "./page";
import { __resetForTests, openAppDb, STORE_KV } from "@/lib/idb/db";
import { KEY_REVIEW_SESSION } from "@/lib/storage/keys";
import { DEFAULT_LIMITS } from "@/lib/review/session";
import type { BackupFile } from "@/lib/backup/schema";
import { isBackupFile } from "@/lib/backup/schema";

const STABLE_SEED = {
  seedPokemon: [] as unknown[],
  seedEvolutionCards: [] as unknown[],
  seedReverseEvolutionCards: [] as unknown[],
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/settings",
}));

vi.mock("@/lib/auth/AuthContext", () => ({
  useAuth: () => ({ user: null, db: null, loading: false }),
}));

vi.mock("@/components/theme/FavouriteThemeProvider", () => ({
  useFavourite: () => ({ updateFavourite: vi.fn() }),
}));

vi.mock("@/lib/superuser/SuperuserContext", () => ({
  useSuperuser: () => ({
    unlocked: false,
    flags: { pretendAllMastered: false },
    setFlag: vi.fn(),
    anyFlagOn: false,
  }),
}));

vi.mock("@/lib/pokemon/SeedContext", () => ({
  useSeed: () => ({ seed: STABLE_SEED, error: null, retry: vi.fn() }),
}));

async function resetIdb() {
  await __resetForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase("poke-memory");
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

describe("SettingsPage real-IDB backup export (#2474)", () => {
  let capturedBlob: Blob | undefined;
  let createObjectUrlSpy: ReturnType<typeof vi.spyOn>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.spyOn>;
  let anchorClickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    if (typeof HTMLDialogElement !== "undefined") {
      HTMLDialogElement.prototype.showModal ??= function () {};
      HTMLDialogElement.prototype.close ??= function () {};
    }
    window.localStorage.clear();
    await resetIdb();
    capturedBlob = undefined;
    createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((blob: Blob | MediaSource) => {
        capturedBlob = blob as Blob;
        return "blob:test-export";
      });
    revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await resetIdb();
  });

  it.each([
    [
      "en",
      /data & backup/i,
      /^export$/i,
      "Couldn't read your saved progress, so nothing was downloaded. Reload the page and try again.",
    ],
    [
      "ja",
      /データとバックアップ/,
      /^エクスポート$/,
      "保存された進捗を読み込めなかったため、何もダウンロードされませんでした。ページを再読み込みしてもう一度お試しください。",
    ],
    [
      "zh-Hans",
      /数据与备份/,
      /^导出$/,
      "无法读取你保存的进度，因此未下载任何内容。请重新加载页面后重试。",
    ],
    [
      "zh-Hant",
      /資料與備份/,
      /^匯出$/,
      "無法讀取你儲存的進度，因此未下載任何內容。請重新載入頁面後再試一次。",
    ],
  ] as const)(
    "downloads nothing and shows the translated error in %s when IndexedDB holds an object record and localStorage is absent",
    async (locale, sectionLabel, buttonLabel, expectedError) => {
      const db = await openAppDb();
      await db.put(
        STORE_KV,
        { cards: [{ id: 1, name: "bulbasaur" }], limits: DEFAULT_LIMITS },
        KEY_REVIEW_SESSION,
      );
      expect(window.localStorage.getItem(KEY_REVIEW_SESSION)).toBeNull();

      const user = userEvent.setup();
      renderWithIntl(<SettingsPage />, { locale });

      const sectionBtn = await screen.findByRole("button", { name: sectionLabel });
      await user.click(sectionBtn);

      const exportBtn = await screen.findByRole("button", { name: buttonLabel });
      await user.click(exportBtn);

      expect(await screen.findByRole("alert")).toHaveTextContent(expectedError);
      expect(createObjectUrlSpy).not.toHaveBeenCalled();
      expect(anchorClickSpy).not.toHaveBeenCalled();
      expect(capturedBlob).toBeUndefined();
    },
  );

  it("still exports cleanly on a genuinely fresh device with absent IndexedDB and localStorage records", async () => {
    expect(window.localStorage.getItem(KEY_REVIEW_SESSION)).toBeNull();

    const user = userEvent.setup();
    renderWithIntl(<SettingsPage />, { locale: "en" });

    const sectionBtn = await screen.findByRole("button", { name: /data & backup/i });
    await user.click(sectionBtn);

    const exportBtn = await screen.findByRole("button", { name: /^export$/i });
    await user.click(exportBtn);

    await waitFor(() => expect(createObjectUrlSpy).toHaveBeenCalledOnce());
    expect(anchorClickSpy).toHaveBeenCalledOnce();
    expect(capturedBlob).toBeDefined();
    const parsed = JSON.parse(await capturedBlob!.text()) as BackupFile;
    expect(isBackupFile(parsed)).toBe(true);
    expect(parsed.cards).toEqual([]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(revokeObjectUrlSpy).toBeDefined();
  });
});
