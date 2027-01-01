---
id: CON-002
type: constraint
title: Geschützte Integration
status: draft
created: 2026-12-31
updated: 2026-12-31
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [constraint]
category: technical
---

# Geschützte Integration

**Randbedingung.** `main` ist geschützt; keine direkten Pushes und keine automatischen Merges. Der finale PR benötigt mindestens eine menschliche Freigabe und erforderliche grüne Checks; Integration erfolgt manuell per Rebase-and-merge.

**Herkunft.** [[SRC-001-software-factory-konzept]].

**Auswirkung.** [[CC-002-test-first-und-reviews]] und [[RS-001-feature-vom-start-bis-zum-merge]] enden nicht mit einem automatischen Merge.
