## MODIFIED Requirements

### Requirement: Timeline under pretend-all-mastered (baseline)

With `pretendAllMastered` on, every name-card species SHALL be synthesised as introduced and mastered at
the UTC-midnight start of the 90-day daily window (`dailyWindowStartMs(nowMs)`), and each card SHALL
project with a stability of 9,999 days. Both past and future directions SHALL read flat at full across
every checkpoint, including the first past snapshot at the far left of the slider at any time of day.

#### Scenario: Flag on with an empty log

- **WHEN** the flag is on and there are no grades
- **THEN** every past snapshot, from the first through now, shows every species introduced and mastered

#### Scenario: Far left of the slider

- **WHEN** the flag is on, at any time of day (midnight or non-midnight UTC), and the slider is at 0
- **THEN** the counts read full for every species in the active locale
