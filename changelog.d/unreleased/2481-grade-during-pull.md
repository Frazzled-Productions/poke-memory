---
kind: fixed
issue: 2481
---
- Preserved local grades saved while a cloud sync pull is in flight by re-reading and merging the session atomically after pull requests complete, preventing graded cards from briefly reverting until the next pull.
