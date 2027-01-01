## MODIFIED Requirements

### Requirement: Share fallback order (baseline)

Both share buttons SHALL try, in order: Web Share with PNG when `canShare` accepts files; Web Share with text when file sharing is unavailable; a `poke-memory.png` download when an image exists; clipboard text. Dismissing either share sheet (`AbortError`) SHALL stop quietly without downloading or copying. Other file-share errors SHALL skip the text sheet and continue to download or clipboard; other text-share errors SHALL continue to download or clipboard. A copy result SHALL show for 2 seconds.

#### Scenario: Player dismisses the file sheet

- **WHEN** the file `share` rejects with `AbortError`
- **THEN** nothing else happens

#### Scenario: Player dismisses the text sheet

- **WHEN** file sharing is unavailable and the text `share` rejects with `AbortError`
- **THEN** nothing else happens: no PNG downloads, nothing is copied to the clipboard, and no status message appears

#### Scenario: Text share fails with a non-AbortError

- **WHEN** file sharing is unavailable and the text `share` rejects with an error other than `AbortError`
- **THEN** the PNG downloads if available, or otherwise the text is copied to the clipboard

#### Scenario: Offline desktop browser with no Web Share

- **WHEN** the image renders and `navigator.share` is absent
- **THEN** the PNG downloads

#### Scenario: Nothing works

- **WHEN** no image, no Web Share and no clipboard exist
- **THEN** an error message shows for 2 seconds
