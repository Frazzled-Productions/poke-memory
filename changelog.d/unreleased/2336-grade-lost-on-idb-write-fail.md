---
kind: fixed
issue: 2336
---
- Grade-log writes (`appendGradeEntry`, `removeGradeEntry`, `mergeGradeLogAtomic`, and `saveGradeLog`) now fall back cleanly to localStorage without dropping prior IndexedDB history when an IndexedDB write fails, reconcile back into IndexedDB on reload, and return `null` without emitting events if both stores fail.
