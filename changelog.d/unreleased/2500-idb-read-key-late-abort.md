---
kind: fixed
issue: 2500
---
- Await readonly transaction completion (`tx.done`) in `idbReadKey` so a late transaction abort after `get` resolves still triggers key isolation in `idbGet` and retries in `idbTryGet` (#2500).
