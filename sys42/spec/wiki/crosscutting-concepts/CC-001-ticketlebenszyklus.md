---
id: CC-001
type: crosscutting-concept
title: Ticketlebenszyklus
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [crosscutting-concept]
category:
applies-to: []
drivers: []
decisions: []
state: target
superseded-by:
---

# Ticketlebenszyklus

> follows [[arc42]] (section 8)

## Concept

Features, User Stories, Bugs und Chores sind dauerhafte GitHub-Issues. Ein Feature gruppiert Stories; Bugs und Chores können unabhängig sein. Ein Chore ändert keine fachliche Logik.

Offene Tickets ohne Project-Status liegen in der **Inbox**: Fragen, Ideen, Meldungen und Ergebnisse von Diskussionen, auch ohne Typ. Die Person macht daraus ein Feature, eine User Story, einen Bug oder ein Chore im `Backlog` oder lehnt sie mit Begründung ab ([[DR-007-inbox-als-tickets-ohne-status]]).

Project-Status: `Backlog`, `Ready`, `Doing`, `In Review`, `Done`. `Ready` verlangt vollständiges Refinement und testbare Kriterien. Ab `Doing` sind Story-Inhalte gesperrt; nur Product Owner und Architecture Lead dürfen sie direkt ändern. Solche Änderungen invalidieren einen laufenden Run. Ein Rücksetzen auf `Ready` hebt die Inhaltssperre nicht auf. `In Review` beginnt mit dem PR, `Done` mit dem Merge: Der PR verlinkt seine Tickets und Tasks, GitHub schließt sie. Ein Feature wird `Done`, wenn sein PR gemergt und keine seiner Stories mehr offen ist.

`Obsolete` ist kein eigener Project-Status: Issue schließen, `obsolete` kennzeichnen und bei Bedarf als neue Story kopieren. Änderungen außerhalb des Dashboards werden erkannt und protokolliert; nicht autorisierte Änderungen werden markiert, nicht still zurückgesetzt.

Jede Story beschreibt möglichst eine UI-Interaktion und enthält Persona, Gherkin-Akzeptanzkriterien, genau zwei Abuse Stories und ein Threat Model. Konkrete Kriterien bleiben in GitHub.

Ein Bug nennt die verletzte User Story, die verletzte Qualitätsanforderung (`QR-*`) oder beides. Ohne gültigen Verweis erreicht er `Ready` nicht. In der Inbox ist die Angabe freiwillig.
