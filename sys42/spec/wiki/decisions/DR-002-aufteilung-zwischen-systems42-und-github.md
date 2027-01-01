---
id: DR-002
type: decision-record
title: Aufteilung zwischen systems42 und GitHub
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CON-001-lokales-dashboard-und-datenquellen]]"]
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

# Aufteilung zwischen systems42 und GitHub

> follows [[MADR]]

## Context and Problem Statement

Anforderungen und Tickets haben verschiedene Lebenszyklen. Wo wird was geführt, ohne doppelte Pflege?

## Considered Options

1. Alles, auch User Stories, im systems42-Wiki.
2. Dauerhaft Geltendes im Wiki, abzuarbeitende Arbeit in GitHub Issues.

## Decision Outcome

Gewählt: **Option 2**, weil Tickets das Repository nicht füllen sollen und mit Commits verknüpfbar sein müssen.

- Epics und Features: Inhalt, Priorität und Release führt systems42; das Feature-Issue führt den Status und verlinkt die `FR-ID`.
- User Stories, Bugs und Chores: nur GitHub Issues, keine Draft-Items.
- Quality Requirements, Constraints und Spezifikations-Issues (`ISS-*`): nur systems42.

### Consequences

- Good: Jede Information hat eine führende Stelle.
- Bad: Backlog-Sicht und Story Map von systems42 enden auf Feature-Ebene.
