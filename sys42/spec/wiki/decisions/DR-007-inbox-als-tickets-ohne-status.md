---
id: DR-007
type: decision-record
title: Inbox als Tickets ohne Status
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CC-001-ticketlebenszyklus]]", "[[DR-002-aufteilung-zwischen-spezifikation-und-github]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-001-lokales-dashboard-und-datenquellen]]"]
amends: []
superseded-by: []
---

# Inbox als Tickets ohne Status

> follows [[MADR]]

## Context and Problem Statement

Der Standard systems42 sieht für Fragen eigene Seiten (`ISS-*`) und für Eingänge den Ordner `sys42/spec/inbox/` vor. Daneben führt die Factory Tickets. Offene Punkte lagen dadurch an drei Stellen, manche doppelt. Wo stehen Fragen und Ideen, bis jemand entscheidet?

## Considered Options

1. Beim Standard bleiben: `ISS-*`-Seiten und Ordner.
2. Inbox zeigt alle offenen Tickets.
3. Inbox zeigt offene Tickets ohne Project-Status.
4. Eigener Typ `Frage` im Backlog.

## Decision Outcome

Gewählt: **Option 3**. Option 2 zeigt fast dasselbe wie das Backlog. Option 4 bringt Tickets ins Backlog, die noch keine Arbeit sind.

- Ein Ticket in der Inbox braucht keinen Typ.
- Die Person entscheidet: Sie macht daraus ein Feature, eine User Story, einen Bug oder ein Chore im `Backlog`, oder sie lehnt es mit Begründung ab. Die Begründung steht als Kommentar am geschlossenen Ticket.
- Das Ergebnis einer Diskussion wird nach Prüfung durch die Person ein Ticket in der Inbox.
- Neue `ISS-*`-Seiten entstehen nicht. `sys42/spec/inbox/` bleibt leer.

### Consequences

- Good: Jeder offene Punkt steht an einer Stelle und lässt sich abschließen.
- Good: Im Backlog steht nur, was jemand umsetzen soll.
- Bad: Abweichung vom Standard systems42; dessen Schleifen Capture und Resolve sehen Fragen und Notizen nicht mehr.
- Bad: Das GitHub Project darf neuen Tickets nicht automatisch einen Status geben, sonst umgehen sie die Inbox.
- Übergang: ISS-001, ISS-002, ISS-004 und ISS-005 sind jetzt [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76), [Ticket #77](https://github.com/ChrisKrt/SoftwareFactory42/issues/77), [Ticket #78](https://github.com/ChrisKrt/SoftwareFactory42/issues/78) und [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79). Ihre IDs werden nicht neu vergeben. [[ISS-003-github-konfiguration]] ist beantwortet und bleibt als Nachweis.
