---
kind: fixed
issue: 2479
---
- Retries partially restored account archives on subsequent loads without overwriting newer progress or losing leftover unsent grades on the next account switch, and keeps the local pending-grade queue after `pagehide` beacons until a later pull or drain confirms delivery.
