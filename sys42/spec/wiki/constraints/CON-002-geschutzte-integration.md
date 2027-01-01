---
id: CON-002
type: constraint
title: Geschützte Integration
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [constraint]
category: technical
---

# Geschützte Integration

**Randbedingung.** `main` ist geschützt; keine direkten Pushes und keine automatischen Merges. Der finale PR benötigt mindestens eine menschliche Freigabe und erforderliche grüne Checks; Integration erfolgt manuell per Rebase-and-merge.

**Ausnahme.** PRs, die unter dem Konto der verantwortlichen Person selbst entstehen, darf diese ohne Freigabe manuell mergen, weil GitHub die Freigabe eigener PRs nicht zulässt. Die Ausnahme gilt nur über einen PR und nicht für PRs des Agenten. Entschieden von Christian am 2027-01-01.

**Herkunft.** [[SRC-001-software-factory-konzept]].

**Auswirkung.** [[CC-002-test-first-und-reviews]] und [[RS-001-feature-vom-start-bis-zum-merge]] enden nicht mit einem automatischen Merge.
