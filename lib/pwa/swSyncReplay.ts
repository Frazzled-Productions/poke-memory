/**
 * Owner-isolated, revision-exact IndexedDB replay logic for the service worker
 * Background Sync handler (#1054, #1072, #2479).
 *
 * Extracted from `app/sw.ts` (following `lib/pwa/swIdb.ts`) so the multi-owner
 * and concurrent-write invariants can be unit-tested directly against
 * `fake-indexeddb` without a real `ServiceWorkerGlobalScope`.
 *
 * Pure worker-safe module: zero `window` or `localStorage` dependencies.
 */

export type CloudRowRevisionLike = {
  card_type?: unknown;
  subject_key?: unknown;
  locale?: unknown;
  user_id?: unknown;
  reps?: unknown;
  lapses?: unknown;
  last_review?: unknown;
  first_seen?: unknown;
  stability?: unknown;
  difficulty?: unknown;
  elapsed_days?: unknown;
  scheduled_days?: unknown;
  due_date?: unknown;
  fsrs_state?: unknown;
  seen_in_pasture?: unknown;
  hidden_since?: unknown;
};

/**
 * Single source of truth for comparing two serialised `CloudRow` revisions
 * (reused by both the SW replay pruner and `lib/storage/archiveMerge.ts`).
 */
export function isSameCloudRowRevision(
  a: CloudRowRevisionLike,
  b: CloudRowRevisionLike,
): boolean {
  return (
    a.reps === b.reps &&
    a.lapses === b.lapses &&
    (a.last_review ?? null) === (b.last_review ?? null) &&
    (a.first_seen ?? null) === (b.first_seen ?? null) &&
    a.stability === b.stability &&
    a.difficulty === b.difficulty &&
    (a.elapsed_days ?? 0) === (b.elapsed_days ?? 0) &&
    a.scheduled_days === b.scheduled_days &&
    a.due_date === b.due_date &&
    a.fsrs_state === b.fsrs_state &&
    (a.seen_in_pasture === true) === (b.seen_in_pasture === true) &&
    (a.hidden_since ?? null) === (b.hidden_since ?? null)
  );
}

function rowOwner(row: CloudRowRevisionLike): string | null {
  return typeof row.user_id === "string" && row.user_id.length > 0 ? row.user_id : null;
}

function rowIdentityKey(row: CloudRowRevisionLike): string {
  const owner = rowOwner(row) ?? "";
  const cardType = typeof row.card_type === "string" ? row.card_type : "";
  const subjectKey = typeof row.subject_key === "string" ? row.subject_key : "";
  const locale = typeof row.locale === "string" ? row.locale : "en";
  return `${owner}\0${cardType}:${subjectKey}:${locale}`;
}

function parseSwQueueRaw(raw: unknown): CloudRowRevisionLike[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CloudRowRevisionLike =>
        typeof item === "object" && item !== null && !Array.isArray(item),
    );
  } catch {
    return [];
  }
}

function selectReplayBatches(
  queue: readonly CloudRowRevisionLike[],
  activeOwnerId: string | null,
): CloudRowRevisionLike[][] {
  if (activeOwnerId !== null) {
    const ownerBatch = queue.filter((row) => {
      const owner = rowOwner(row);
      return owner === activeOwnerId || owner === null;
    });
    return ownerBatch.length > 0 ? [ownerBatch] : [];
  }
  const byOwner = new Map<string | null, CloudRowRevisionLike[]>();
  for (const row of queue) {
    const owner = rowOwner(row);
    const list = byOwner.get(owner);
    if (list) list.push(row);
    else byOwner.set(owner, [row]);
  }
  return Array.from(byOwner.values());
}

async function readQueueAndOwnerFromIdb(
  db: IDBDatabase,
  storeName: string,
  queueKey: string,
  activeOwnerKey: string,
): Promise<{ queue: CloudRowRevisionLike[]; activeOwnerId: string | null }> {
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    let queueRaw: unknown = null;
    let ownerRaw: unknown = null;
    const queueReq = store.get(queueKey);
    const ownerReq = store.get(activeOwnerKey);
    queueReq.onsuccess = () => {
      queueRaw = queueReq.result;
    };
    ownerReq.onsuccess = () => {
      ownerRaw = ownerReq.result;
    };
    tx.oncomplete = () => {
      const activeOwnerId =
        typeof ownerRaw === "string" && ownerRaw.length > 0 ? ownerRaw : null;
      resolve({ queue: parseSwQueueRaw(queueRaw), activeOwnerId });
    };
    tx.onerror = () => resolve({ queue: [], activeOwnerId: null });
    tx.onabort = () => resolve({ queue: [], activeOwnerId: null });
  });
}

async function pruneAcknowledgedSwRowsFromIdb(
  db: IDBDatabase,
  storeName: string,
  queueKey: string,
  acknowledged: readonly CloudRowRevisionLike[],
): Promise<void> {
  const ackByKey = new Map<string, CloudRowRevisionLike[]>();
  for (const row of acknowledged) {
    const key = rowIdentityKey(row);
    const list = ackByKey.get(key);
    if (list) list.push(row);
    else ackByKey.set(key, [row]);
  }

  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const getReq = store.get(queueKey);
    getReq.onsuccess = () => {
      const currentRows = parseSwQueueRaw(getReq.result);
      if (currentRows.length === 0) return;
      const remaining = currentRows.filter((row) => {
        const matches = ackByKey.get(rowIdentityKey(row));
        return !(matches && matches.some((ack) => isSameCloudRowRevision(row, ack)));
      });
      if (remaining.length === 0) {
        store.delete(queueKey);
      } else {
        store.put(JSON.stringify(remaining), queueKey);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

async function isWrongUserResponse(res: Response): Promise<boolean> {
  try {
    const body = (await res.json()) as { error?: unknown } | null;
    return body?.error === "wrong_user";
  } catch {
    return false;
  }
}

export type SwReplayDeps = {
  openIdb: () => Promise<IDBDatabase>;
  storeName: string;
  queueKey: string;
  activeOwnerKey: string;
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;
};

/**
 * Replays pending grades from IndexedDB to `/api/sync`:
 * - Sends ONLY active-owner rows when `activeOwnerKey` is present (skipping
 *   foreign-owner rows without triggering a 403 `wrong_user`), or partitions
 *   into strictly single-owner batches when absent.
 * - Never deletes foreign-owner rows on 401/403 (`wrong_user` leaves all rows
 *   intact and resolves cleanly so Background Sync does not loop).
 * - On 2xx success, atomically removes ONLY the exact acknowledged revisions
 *   inside a single `readwrite` transaction so concurrent writes, re-grades,
 *   and foreign-owner rows survive intact (#2479).
 */
export async function replayPendingQueueFromSw(deps: SwReplayDeps): Promise<void> {
  let db: IDBDatabase;
  try {
    db = await deps.openIdb();
  } catch {
    return;
  }

  const { queue, activeOwnerId } = await readQueueAndOwnerFromIdb(
    db,
    deps.storeName,
    deps.queueKey,
    deps.activeOwnerKey,
  );
  if (queue.length === 0) return;

  const batches = selectReplayBatches(queue, activeOwnerId);
  for (const batch of batches) {
    let res: Response;
    try {
      res = await deps.fetchImpl("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cards: batch }),
        credentials: "include",
      });
    } catch {
      throw new Error("[sw-sync] network error posting to /api/sync");
    }

    if (res.status === 401) {
      // Permanent unauthenticated failure: resolve without deleting foreign or
      // un-synced rows so Background Sync stops retrying.
      return;
    }

    if (res.status === 403) {
      // Never delete foreign-owner rows on 403 / wrong_user. When active owner
      // was unknown and we are trying single-owner batches, continue to any
      // remaining owner batch; otherwise resolve cleanly.
      if (activeOwnerId === null && (await isWrongUserResponse(res))) {
        continue;
      }
      return;
    }

    if (!res.ok) {
      throw new Error(`[sw-sync] /api/sync returned ${String(res.status)}`);
    }

    await pruneAcknowledgedSwRowsFromIdb(db, deps.storeName, deps.queueKey, batch);
  }
}
