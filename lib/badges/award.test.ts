import { beforeEach, describe, expect, it, vi } from "vitest";
import { awardNewBadges } from "./award";
import { checkBadges } from "./check";
import { loadSettings, saveSettings } from "@/lib/settings/persistence";

vi.mock("./check", () => ({ checkBadges: vi.fn() }));
vi.mock("@/lib/settings/persistence", () => ({ loadSettings: vi.fn(), saveSettings: vi.fn() }));

const NOW = new Date("2026-05-31T08:00:00.000Z");
const held = { id: "held", earnedAt: "2026-05-01T00:00:00.000Z" };
const stored = {
  earnedBadges: [held],
  streakProtection: { balance: 0, spendDates: ["2026-05-30"] },
};

beforeEach(() => {
  vi.mocked(loadSettings).mockReset().mockReturnValue(stored as never);
  vi.mocked(saveSettings).mockReset();
  vi.mocked(checkBadges).mockReset().mockReturnValue([]);
});

describe("awardNewBadges", () => {
  it("adds the badge to the settings stored now, keeping held badges and spent tokens", () => {
    vi.mocked(checkBadges).mockReturnValue([{ id: "new" }] as never);
    expect(awardNewBadges(new Set([1]), NOW)).toEqual([{ id: "new" }]);
    expect(saveSettings).toHaveBeenCalledExactlyOnceWith({
      ...stored,
      earnedBadges: [held, { id: "new", earnedAt: NOW.toISOString() }],
    });
  });

  it("checks against the badges stored now and saves nothing when none is new", () => {
    expect(awardNewBadges(new Set([1]), NOW)).toEqual([]);
    expect(vi.mocked(checkBadges).mock.calls[0][2]).toEqual(new Set(["held"]));
    expect(saveSettings).not.toHaveBeenCalled();
  });
});
