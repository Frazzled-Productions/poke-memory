/**
 * Pure generation-tracked state machine for single-step Practice Undo (#2347).
 *
 * Keeps the undo slot honest across both signed-in (cloud-held) and guest /
 * superuser-guarded (no cloud hold) sessions:
 * - Starting a new grade clears any previously armed snapshot immediately and
 *   bumps the generation so a failed save on the new grade never leaves the
 *   prior grade armed.
 * - An older grade's in-flight persistence carries its starting generation and
 *   is ignored if a newer grade, hold commit, or undo has already advanced the
 *   slot.
 */

export interface UndoSlot<T> {
  readonly generation: number;
  readonly snapshot: T | null;
}

export function createUndoSlot<T>(): UndoSlot<T> {
  return { generation: 0, snapshot: null };
}

/**
 * Clears any armed snapshot and advances the generation so in-flight saves
 * from superseded grades cannot re-arm a stale snapshot.
 */
export function clearUndoSlot<T>(slot: UndoSlot<T>): UndoSlot<T> {
  return { generation: slot.generation + 1, snapshot: null };
}

/**
 * Arms `snapshot` only when `gradeGeneration` matches the slot's current
 * generation. Stale completions from earlier grades are ignored.
 */
export function armUndoSnapshot<T>(
  slot: UndoSlot<T>,
  gradeGeneration: number,
  snapshot: T,
): { slot: UndoSlot<T>; armed: boolean } {
  if (slot.generation !== gradeGeneration) {
    return { slot, armed: false };
  }
  return {
    slot: { generation: slot.generation, snapshot },
    armed: true,
  };
}

/**
 * Consumes the currently armed snapshot (if any) and advances the generation
 * so the same grade cannot be undone twice or re-armed afterwards.
 */
export function takeUndoSnapshot<T>(
  slot: UndoSlot<T>,
): { snapshot: T | null; next: UndoSlot<T> } {
  if (slot.snapshot === null) {
    return { snapshot: null, next: slot };
  }
  return {
    snapshot: slot.snapshot,
    next: { generation: slot.generation + 1, snapshot: null },
  };
}
