---
id: FR-001
type: functional-requirement
title: Backlog verwalten
status: draft
created: 2026-12-31
updated: 2026-12-31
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

# Backlog verwalten

## Rationale

Die tägliche Planung soll in einer Oberfläche stattfinden, ohne GitHub als Quelle zu ersetzen.

## Requirement

Das Dashboard bedient genau ein GitHub Project mit Backlog-, Kanban- und Sprint-Sichten. Nutzende legen Features, Stories, Bugs und Chores an und verknüpfen sie; sie pflegen Status und Assignee, bearbeiten Story-Inhalte im erlaubten Rahmen und können obsolete Stories schließen und kopieren. Die Inbox zeigt Tickets, über die noch niemand entschieden hat. Details und Berechtigungen: [[CC-001-ticketlebenszyklus]].

Der Refinement-Agent darf innerhalb eines expliziten Auftrags vor `Doing` Issues erstellen und bearbeiten. Projekt-Schema und Organisationsverwaltung bleiben in GitHub.

## Acceptance criteria

```gherkin
Scenario: Inbox zeigt nur offene Tickets ohne Status
  Given ein offenes Ticket ohne Status und eines im Status Backlog
  When ich die Inbox öffne
  Then sehe ich nur das Ticket ohne Status
  And die Ansichten des Backlogs zeigen es nicht

Scenario: GitHub nimmt ein neues Ticket selbst ins Project auf
  Given GitHub fügt neue Tickets automatisch dem Project hinzu
  When ich im Dashboard ein Ticket mit Typ anlege
  Then steht es genau einmal im Backlog
  And ich sehe keine Fehlermeldung

Scenario: Ticket aus der Inbox übernehmen
  Given ein Ticket ohne Typ in der Inbox
  When ich einen Typ wähle und es übernehme
  Then steht es mit diesem Typ im Backlog
  And es liegt nicht mehr in der Inbox

Scenario: Ticket aus der Inbox ablehnen
  Given ein Ticket in der Inbox
  When ich es mit einer Begründung ablehne
  Then ist es geschlossen
  And die Begründung steht als Kommentar am Ticket

Scenario: Ablehnen ohne Begründung
  Given ein Ticket in der Inbox
  When ich es ohne Begründung ablehnen will
  Then bleibt es offen in der Inbox
```

## Hierarchy

- **Parent:** see `parent:`.
- Die konkreten UI-Interaktionen und ihre Akzeptanzkriterien stehen in GitHub User Stories, nicht als duplizierte Stories in der Spezifikation.

> [!note] Open points
> Verfügbare GitHub-Felder und Beziehungen: [[ISS-003-github-konfiguration]].
