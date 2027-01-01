## MODIFIED Requirements

### Requirement: Undo reverts one grade while it is still on the device (baseline)

Undo SHALL be one step, armed only after the save succeeds and the log entry exists, and SHALL expire when a held
grade commits or when a subsequent grade starts for any user (including guests). Stale in-flight saves from earlier
grades SHALL NOT re-arm Undo. Undo by button or shortcut SHALL wait for pending saves, drop any held grade, restore
cards, tallies and the learning queue, save, remove the log entry, roll back the summary and return to the card
revealed.

#### Scenario: Signed in, undo in time
- **WHEN** a signed-in player undoes before the hold commits
- **THEN** the grade never reaches the cloud

#### Scenario: Guest
- **WHEN** a guest grades and undoes
- **THEN** there is no hold, and undo reverts the device state

#### Scenario: Guest, next save fails
- **WHEN** a guest grades A, then grades B with a failing save
- **THEN** Undo is cleared when B starts and stays off after the failed save so neither the Undo button nor Cmd/Ctrl+Z reverts A
