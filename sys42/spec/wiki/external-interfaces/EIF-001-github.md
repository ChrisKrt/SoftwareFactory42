---
id: EIF-001
type: external-interface
title: GitHub
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [external-interface]
partner: GitHub
tier:
short-title:
flows:
  - data: Issues und Project-Daten
    direction: inbound
    format: GitHub API
  - data: Änderungen an Issues und Project-Daten
    direction: outbound
    format: GitHub API
  - data: Run- und PR-Status
    direction: inbound
    format: GitHub API
  - data: Reviews, Kommentare und Merge der Person
    direction: outbound
    format: GitHub API
  - data: Auftrag und Kontext
    direction: outbound
    format: offen
---

# GitHub

**Zweck.** Verbindliche Quelle für Issues, Project-Daten, Repository, PRs und Checks; später Ausführungsumgebung für Cloud-Agenten.

**Datenflüsse.** Das Dashboard liest und schreibt Issues und Project-Daten direkt bei GitHub, übergibt Run-Kontext und zeigt Ergebnisse und Checks. Review und Merge sendet es mit der Anmeldung der Person, nie mit der des Agenten. Ein lokaler Git-Pull aktualisiert keine Project-Daten.

**Kontext.** [[CTX-001-systemkontext-factory-dashboard]].

> [!note] Open points
> APIs und Rechte: [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76), [[ISS-003-github-konfiguration]].
