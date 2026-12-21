## MODIFIED Requirements

### Requirement: Bullet formatting (baseline)

`BulletText` SHALL render backtick spans as code, `http(s)` Markdown links as links opening a new tab, a link
with any other scheme as its plain label, and `(#N)` as a link to
`github.com/Frazzled-Productions/poke-memory/issues/N`.
Everything else SHALL be plain text.

#### Scenario: Unsafe link

- **WHEN** a bullet has `[x](javascript:alert(1))`
- **THEN** only the text `x` renders

#### Scenario: Issue reference

- **WHEN** a bullet ends `(#2000)`
- **THEN** it links to `https://github.com/Frazzled-Productions/poke-memory/issues/2000`

Source: `components/whats-new/BulletText.tsx:14`, `components/whats-new/BulletText.tsx:24`, `components/whats-new/BulletText.tsx:37`, `components/whats-new/BulletText.tsx:58`, `components/whats-new/BulletText.test.tsx:1`.
