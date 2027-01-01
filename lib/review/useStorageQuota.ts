"use client";

import { useState, useCallback } from "react";
import type { SaveResult } from "./persistence";

export type StorageQuotaEvent =
  | { type: "save"; result: SaveResult }
  | { type: "dismiss" };

/**
 * Pure state transition for the storage-quota warning banner (#2346).
 * Any failed save (`quota` or `unknown`) raises the warning; a subsequent
 * successful save or an explicit dismiss clears it.
 */
export function reduceStorageQuota(
  _quotaExceeded: boolean,
  event: StorageQuotaEvent,
): boolean {
  if (event.type === "dismiss") return false;
  return !event.result.ok;
}

type UseStorageQuotaReturn = {
  quotaExceeded: boolean;
  dismiss: () => void;
  notifySaveResult: (result: SaveResult) => void;
};

export function useStorageQuota(): UseStorageQuotaReturn {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const notifySaveResult = useCallback((result: SaveResult) => {
    setQuotaExceeded((prev) => reduceStorageQuota(prev, { type: "save", result }));
  }, []);

  const dismiss = useCallback(() => {
    setQuotaExceeded((prev) => reduceStorageQuota(prev, { type: "dismiss" }));
  }, []);

  return { quotaExceeded, dismiss, notifySaveResult };
}
