## Root cause

All three were seen at runtime through tests against the real code, which failed before the fix.

- **#2460.** `applyProtectionStep` skipped only a date equal to `lastEarnCheckDate`. A westward timezone change makes today earlier than that date, so the day counted again and the marker moved back, ready to count the later date again too. Seen: 60 checks over two dates earned 2 tokens.
- **#2352.** Stats, Journey and `ReviewSession.handleGrade` each spread a settings copy read before an await or a timeout. Seen: a spend saved during the load was put back. The issue named only Stats; the other two had the same fault.
- **#2351.** `StreakBadge` read settings, ran the step (which saves the spend), then computed the streak from the first read. Seen: "0-day streak" after a spend, in all four languages.

## Decision: how far back still counts as a timezone change

The issue suggests skipping every date at or before the last counted one. A device whose clock was once wrong could hold a marker years ahead, and that rule would then stop its owner earning tokens until that date. Today such a player recovers. Timezones span 26 hours, so a real change moves the date back by at most two days; anything further is treated as a corrected clock and counting carries on.

## Unchanged behaviour

- WHEN a player already holds tokens, spend dates or badges THEN they SHALL CONTINUE TO hold them.
- WHEN the step runs again on one date THEN it SHALL CONTINUE TO do nothing.
- WHEN a day is missed without a spend THEN the count SHALL CONTINUE TO restart.
