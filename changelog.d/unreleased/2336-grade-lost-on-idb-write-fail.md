---
kind: fixed
issue: 2336
---
- Grade-log writes (`appendGradeEntry`, `removeGradeEntry`, `mergeGradeLogAtomic`, and `saveGradeLog`) now fall back cleanly to localStorage without dropping prior IndexedDB history, resurrecting undone grades on reload, or erasing concurrent second-tab fallback appends, and return `null` without emitting events if both stores fail.
