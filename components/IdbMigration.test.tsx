import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

const { mockMigrate, mockSweep } = vi.hoisted(() => ({
  mockMigrate: vi.fn().mockResolvedValue(undefined),
  mockSweep: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/idb/db", () => ({
  migrateFromLocalStorage: mockMigrate,
  sweepOrphanedPendingQueueOnce: mockSweep,
}));

import { IdbMigration } from "@/components/IdbMigration";

describe("IdbMigration", () => {
  beforeEach(() => {
    mockMigrate.mockClear();
    mockSweep.mockClear();
  });

  it("triggers both migrateFromLocalStorage and sweepOrphanedPendingQueueOnce on mount (#2373)", () => {
    const { container } = render(<IdbMigration />);
    expect(container.firstChild).toBeNull();
    expect(mockMigrate).toHaveBeenCalledTimes(1);
    expect(mockSweep).toHaveBeenCalledTimes(1);
  });
});
