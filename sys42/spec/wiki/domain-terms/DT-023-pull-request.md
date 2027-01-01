---
id: DT-023
type: domain-term
title: Pull Request
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [domain-term]
aliases: []
translations: {}
bounded-context:
agreed: false
stereotype:
---

# Pull Request

**Definition.** Ein GitHub-Änderungsvorschlag für menschliches Review und geschützte Integration nach `main`.

Der Agent erstellt den finalen PR. Seine Beschreibung folgt der Vorlage des Repositories, und er enthält Code, Tests und die passenden Änderungen an sys42 ([[CC-002-test-first-und-reviews]]). Mindestens eine menschliche Freigabe und erforderliche grüne Checks sind Pflicht; der Merge erfolgt manuell per Rebase-and-merge.
