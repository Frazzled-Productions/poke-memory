## Why

Three faults change a player's streak protection by mistake, or report it wrongly:

- Changing timezone back and forth over two reviewed dates counts the same days again and again, so a token arrives after an hour instead of 30 days (#2460).
- A badge save writes back settings read earlier, which can undo a token spend, or anything else saved in between (#2352).
- On the morning a token saves a streak, Practice says it saved a "0-day streak" and shows "Start streak" (#2351).

## What Changes

- A review day counts towards the next token only if it is later than the last counted day.
- Every badge save adds the badge to the settings stored at that moment. Stats, Journey and Practice share one helper for it.
- Practice reads the streak after the protection step, not before.

## Capabilities

### Modified Capabilities

- `stats-and-streaks`: token counting, the token toast and the Stats load.
- `journey-badges-and-sharing`: both badge awards.

## Also touches

- Review and quiz screens (home): the token toast, the mobile streak chip and the milestone celebration show the bridged streak. A milestone reached through a bridge can now show with the token toast, where it used to wait for the next event.
- Stats and Journey: only the badge save changes.
- Pokédex, Pasture, Settings and What's new: no change, because none of them awards badges or runs the step.
- Guest mode (localStorage): same rules, same stored shape.
- Cloud sync and database migrations: no change, because no field is added. Fewer stale settings are pushed.
- Superuser mode and QA-seed scenarios: no change, because the badge guard and the force flags are as they were.
- Locales (en, ja, zh-Hans, zh-Hant, pseudo-locale): no wording changes. The number inside the existing toast is now right, tested in all four.
- Push notifications and the service worker (offline), sign-in, privacy notice and sub-processors: no change, because none reads this code.
- Accessibility (keyboard, screen reader, reduced motion): same elements; the announced number is right.
- README screenshots: no change, because the screenshot seed spends no token.
- Changelog fragments and the release: one `fixed` fragment. CI and GitHub Actions: no change.

## Out of scope

- Tokens spent for a day another device has already reviewed (#2272).
- Balances already earned through a timezone change: nobody loses a token.

## Owner decisions

- 23 December 2026: a fix must not take away a streak, badge or token a player already has.
- 23 December 2026: no new or changed on-screen words.

## Removes

Three copies of the badge-saving code, replaced by `lib/badges/award.ts`.

## Clarifications

None needed on 23 December 2026: the issues state the expected behaviour.
