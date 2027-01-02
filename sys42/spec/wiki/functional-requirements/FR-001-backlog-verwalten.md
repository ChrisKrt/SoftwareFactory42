---
id: FR-001
type: functional-requirement
title: Backlog verwalten
status: draft
created: 2026-12-31
updated: 2027-01-02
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

Agenten schlagen vor `Doing` neue Issues, Änderungen und die Einordnung der Inbox vor. Erst wenn die Person einen Vorschlag übernimmt, schreibt ihn das Dashboard. Projekt-Schema und Organisationsverwaltung bleiben in GitHub.

## Hierarchy

- **Parent:** see `parent:`.
- Die konkreten UI-Interaktionen und ihre Akzeptanzkriterien stehen in GitHub User Stories, nicht als duplizierte Stories in der Spezifikation. Zur Inbox: [Ticket #86](https://github.com/ChrisKrt/SoftwareFactory42/issues/86), zum Anlegen: [Ticket #87](https://github.com/ChrisKrt/SoftwareFactory42/issues/87).

> [!note] Open points
> Verfügbare GitHub-Felder und Beziehungen: [[ISS-003-github-konfiguration]].
