---
kind: fixed
issue: 2347
---
- Clear any previously armed Undo snapshot when a new grade begins so a failed save as a guest never leaves Undo active to revert two grades (#2347).
