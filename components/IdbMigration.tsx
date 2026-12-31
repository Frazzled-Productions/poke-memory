"use client";

import { useEffect } from "react";
import { migrateFromLocalStorage, sweepOrphanedPendingQueueOnce } from "@/lib/idb/db";

/**
 * Mounts in the root layout and runs the one-time migration from localStorage
 * to IndexedDB plus the one-time orphaned pending-grade queue sweep (#2373) on
 * the first page load after upgrade. Subsequent loads are cheap no-ops (flags
 * already set in IndexedDB).
 */
export function IdbMigration() {
  useEffect(() => {
    void migrateFromLocalStorage();
    void sweepOrphanedPendingQueueOnce();
  }, []);

  return null;
}
