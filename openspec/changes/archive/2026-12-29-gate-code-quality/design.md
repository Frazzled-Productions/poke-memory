## Context

The shared duplication check scans both revisions by default. Its baseline-file option reads the base commit, which lacks a file on adoption. Knip offers a count ceiling but no comparison by identity.

## Decisions

Use the live base for clone fingerprints and commit the initial ceiling. Compare sorted Knip findings without source positions during installation, then let the reusable workflow enforce its total. Independently compare inventories as multisets so refreshing a baseline cannot admit replacements. Pin the initial inventory digest for adoption on qa. The first promotion to main takes the inventory already checked on qa, which may have shrunk. Keep the two no-op labelling triggers as YAML strings so Knip can parse them.

## Risks

A renamed file can change finding identity. Clean up the affected finding before moving it. Dependency or scanner updates can also change the inventory and require review.
