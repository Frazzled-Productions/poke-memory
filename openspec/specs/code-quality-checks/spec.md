# code-quality-checks Specification

## Purpose
Keep existing debt from blocking unrelated pull requests while detecting new debt.

## Requirements

### Requirement: Reject new clones

CI SHALL reject each additional jscpd clone relative to the base revision.

#### Scenario: Replacement clone
- **WHEN** a pull request removes one clone and introduces a different clone
- **THEN** the duplication check fails

### Requirement: Reject new Knip findings

CI SHALL identify Knip findings by category, path and reported name where applicable.

#### Scenario: Replacement export
- **WHEN** one unused export becomes used and another becomes unused
- **THEN** the dead code check fails

#### Scenario: Unchanged debt
- **WHEN** both scans reproduce the baseline findings
- **THEN** both checks pass
