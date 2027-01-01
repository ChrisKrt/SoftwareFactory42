---
id: FR-004
type: functional-requirement
title: Runs und Ergebnisse verfolgen
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [functional-requirement]
stereotype: prose
level: feature
parent: []
implemented-by: ["[[BB-001-factory-dashboard]]"]
priority: Must
lane: backbone
order:
goal: ["[[GOAL-001-vision-software-factory]]"]
delivery:
delivery-checked:
---

# Runs und Ergebnisse verfolgen

## Rationale

Die verantwortliche Person muss Fortschritt, Risiken und Freigabegrundlagen nachvollziehen können.

## Requirement

Das Dashboard zeigt grobe Run-Phasen, PR- und Check-Status sowie verfügbare Reviews, Findings, Tests, Risiken und menschliche Freigaben. Der finale PR fasst Reviews und Tests knapp zusammen. Vollständige Agenten-Trajectories und der Plan werden nicht dauerhaft gespeichert.

Pull Requests zeigt das Dashboard mit Beschreibung, Änderungen, Checks und Kommentaren. Die Person kann dort Zeilen kommentieren, freigeben, Änderungen verlangen, mergen und die Änderung mit der KI besprechen ([[CON-002-geschutzte-integration]], [[RS-002-ticket-refinen-und-spezifikation-diskutieren]]).

Bei wiederholten unveränderten Findings, fehlendem Fortschritt oder Agent-/Tool-Fehler stoppt die Automation und übergibt Branch und Befunde sichtbar an die verantwortliche Person. Nicht blockierende offene Findings benötigen eine begründete menschliche Akzeptanz.

## Acceptance criteria

```gherkin
Scenario: Chat und Seite meinen denselben Stand eines Pull Requests
  Given ein geöffneter Pull Request, zu dem inzwischen ein neuer Commit kam
  When ich eine Frage dazu stelle, ohne den neuen Stand zu öffnen
  Then bekommt die KI Diff, Checks und markierte Zeilen des angezeigten Stands
  And sie erfährt, dass es einen neueren gibt
```

```gherkin
Scenario: Pull Request im schmalen Fenster prüfen
  Given ein 1024 Pixel breites Fenster mit offener Seitenleiste und offenem Chat
  When ich die Änderungen eines Pull Requests öffne
  Then ist der Review-Knopf ganz zu sehen
  And der Diff bleibt mindestens 280 Pixel breit
```

## Hierarchy

- **Parent:** see `parent:`.
- Konkrete Sichten werden als GitHub User Stories spezifiziert.

> [!note] Open points
> Verfügbarkeit und Aufbewahrung einzelner Run-Ereignisse sind zu klären: [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76).
