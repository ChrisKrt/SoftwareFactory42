---
id: ISS-003
type: issue
title: GitHub Konfiguration
status: resolved
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [issue]
severity: major
kind: question
category:
raised-by:
owner:
resolved: 2027-01-01
---

# GitHub Konfiguration

**Frage.** Unterstützt das Ziel-Repository die benötigten Issue Types, Parent-/Child-Beziehungen und Project-Felder für Status, Iteration und Zuordnung?

**Betrifft.** [[FR-001-backlog-verwalten]], [[CC-001-ticketlebenszyklus]].

**Vorgehen.** Im Zielsystem prüfen. Sind Issue Types nicht verfügbar, Labels als Ersatz verwenden; kein zweites Backlog aufbauen.

**Geprüft (2027-01-01).**

- **Issue Types:** `Feature`, `User Story`, `Bug`, `Chore` und `Task` sind im Konto angelegt und gelten in jedem seiner Repositories ([Doku](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-types)). Labels als Ersatz sind nicht nötig.
- **Parent und Child:** Sub-Issues funktionieren. Jede [[DT-025-task]] hängt an ihrem Ticket.
- **Project:** [Project 11](https://github.com/users/ChrisKrt/projects/11) hat die Status `Backlog`, `Ready`, `Doing`, `In Review` und `Done` sowie `Sprint` als Iteration. Schließt sich ein Issue, setzt das Project es selbst auf `Done`. Der Workflow „Pull request linked to issue“ setzt verlinkte Tickets auf einen eingestellten Status. Gebraucht wird `In Review`, eingestellt war am 2027-01-01 `Doing`. Ändern lässt er sich nur in der Oberfläche von GitHub.
- **Project über die API:** Tokens einer GitHub App und fein abgestufte persönliche Tokens erreichen das Project eines persönlichen Kontos nicht ([Doku](https://docs.github.com/en/enterprise-server@3.22/rest/projects/projects)). Project-Felder schreibt das Dashboard deshalb über die `gh`-Anmeldung der Person mit dem Scope `project`.

**Ergebnis.** GitHub unterstützt alles, was der Ticketlebenszyklus braucht.
