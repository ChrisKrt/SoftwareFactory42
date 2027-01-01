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

**Im Dashboard.** Die Person kann Review und Merge im Dashboard oder in GitHub auslösen, beides unter ihrem eigenen Konto. Das Dashboard hält zusätzlich ein:

- Eine Freigabe zählt nur von einem Menschen mit Schreibrecht, der nicht Autor ist, und nur für den aktuellen Commit.
- Review und Merge gelten für genau den Commit, den die Person gesehen hat. Kommen Commits dazu, lehnt das Dashboard ab.
- Die Ausnahme ist als solche gekennzeichnet und braucht eine eigene Bestätigung. Nur dann verlangt das Dashboard von GitHub, Regeln zu umgehen. Pflicht-Checks umgeht auch sie nicht.
- Die KI löst weder Review noch Merge aus.

**Herkunft.** [[SRC-001-software-factory-konzept]].

**Auswirkung.** [[CC-002-test-first-und-reviews]] und [[RS-001-feature-vom-start-bis-zum-merge]] enden nicht mit einem automatischen Merge.
