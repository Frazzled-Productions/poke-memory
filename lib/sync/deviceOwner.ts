/**
 * Whose data this device holds, and whether this page still belongs to them.
 *
 * Every tab shares one localStorage, one IndexedDB and one session cookie. When
 * another tab switches the device to a second account, a page built from the first
 * account's data must not save or send any of it again: it would become the second
 * account's. The storage and cloud helpers ask `pageIsStale` first.
 *
 * A leaf module: the storage helpers import it, so it reads localStorage itself.
 */
import { KEY_ACCOUNT_SWITCH, KEY_SYNC_STATUS } from "@/lib/storage/keys";

/** Stands for the owner when a record exists but cannot be read: somebody, not a guest. */
export const UNREADABLE_OWNER = "unreadable";

/** The recorded owner: null for a guest's device, or when storage is off. */
export function storedOwner(): string | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY_SYNC_STATUS);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const owner = (JSON.parse(raw) as { ownerUserId?: unknown }).ownerUserId ?? null;
    return owner === null || (typeof owner === "string" && owner !== "") ? owner : UNREADABLE_OWNER;
  } catch {
    return UNREADABLE_OWNER;
  }
}

/**
 * A switch under way, or cut off when its page went away. `archived` once the
 * outgoing account's archive is whole: only then is anything cleared, and from then
 * on the device itself may be half empty, so it must not be archived again.
 */
export type SwitchUnderWay = { to: string; archived: boolean };

export function switchUnderWay(): SwitchUnderWay | null {
  try {
    const raw = window.localStorage.getItem(KEY_ACCOUNT_SWITCH);
    if (raw === null) return null;
    const mark = JSON.parse(raw) as Partial<SwitchUnderWay>;
    return typeof mark.to === "string" ? { to: mark.to, archived: mark.archived === true } : null;
  } catch {
    return null;
  }
}

// Whose data this page was built from; null for a guest's, undefined until
// AuthProvider mounts (and in the service worker and on the server).
let pageOwner: string | null | undefined;

export function setPageOwner(owner: string | null): void {
  pageOwner = owner;
}

export function getPageOwner(): string | null {
  return pageOwner ?? null;
}

/**
 * True once the device holds another account's data than this page was built from,
 * or is on its way there.
 */
export function pageIsStale(): boolean {
  if (pageOwner === undefined) return false;
  if (switchUnderWay() !== null) return true;
  const owner = storedOwner();
  // A guest's page belongs to whoever claims the guest's data.
  if (pageOwner === null) {
    pageOwner = owner;
    return false;
  }
  return owner !== null && owner !== pageOwner;
}
