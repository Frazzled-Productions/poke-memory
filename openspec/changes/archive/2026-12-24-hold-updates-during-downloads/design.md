## Root cause

- **#2356.** The activator asks only `isSessionActive()`. Seen in a test with the real download controller: the message is posted mid-download. The reload that follows in a browser was not run.
- **#2357.** The manifest also matches `public/` files, and `/_next/` appears in the worker's own routing code. Seen: with no `.next` the script wrote a worker with 8 entries and exited 0.

## Decision

The download flag is read from the tab's own module, not localStorage. With a second tab open the worker already refuses to activate, and a stored flag could outlive a crash and block updates for good.

## Unchanged behaviour

- WHEN nothing is downloading and no review is open THEN hiding the tab SHALL CONTINUE TO let the update through.
- WHEN a normal build runs THEN the worker SHALL CONTINUE TO be written.
