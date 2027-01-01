---
kind: fixed
issue: 2481
---
- Atomic cloud-sync merges now fail closed on malformed or non-string session records and preserve IndexedDB availability across transient database open failures, protecting both local progress and the incremental sync cursor.
