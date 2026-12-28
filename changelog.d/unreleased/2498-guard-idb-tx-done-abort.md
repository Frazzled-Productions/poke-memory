---
kind: fixed
issue: 2498
---
- Prevent aborted IndexedDB upgrade, read, and localStorage migration transactions from leaking unhandled `AbortError` promise rejections (#2498, #2496).
