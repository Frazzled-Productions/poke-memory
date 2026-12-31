---
kind: fixed
issue: 2373
---
- Clear any leftover IndexedDB pending-grade queue once on upgrade and before recording a new owner at sign-in so rows left behind by an earlier wipe cannot replay under a different account (#2373).
