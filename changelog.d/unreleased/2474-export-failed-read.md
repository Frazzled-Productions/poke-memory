---
kind: fixed
issue: 2474
---
- Backup export now retries a transient IndexedDB read failure and shows an error instead of downloading an empty or partial backup when saved progress cannot be read.
