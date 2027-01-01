---
kind: fixed
issue: 2337
---
- Ensure Reset progress clears IndexedDB session, grade log, migration flag, and pending-grade queue atomically even after an earlier IndexedDB error on the same page so old progress cannot return after reload (#2337).
