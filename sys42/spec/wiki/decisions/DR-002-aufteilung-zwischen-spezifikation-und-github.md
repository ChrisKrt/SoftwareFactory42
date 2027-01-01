---
id: DR-002
type: decision-record
title: Aufteilung zwischen Spezifikation und GitHub
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CON-001-lokales-dashboard-und-datenquellen]]", "[[DR-007-inbox-als-tickets-ohne-status]]"]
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

# Aufteilung zwischen Spezifikation und GitHub

> follows [[MADR]]

## Context and Problem Statement

Anforderungen und Tickets haben verschiedene Lebenszyklen. Wo wird was geführt, ohne doppelte Pflege?

## Considered Options

1. Alles, auch User Stories, in der Spezifikation.
2. Dauerhaft Geltendes in der Spezifikation, abzuarbeitende Arbeit in GitHub Issues.

## Decision Outcome

Gewählt: **Option 2**, weil Tickets das Repository nicht füllen sollen und mit Commits verknüpfbar sein müssen.

- Epics und Features: Inhalt, Priorität und Release führt die Spezifikation; das Feature-Issue führt den Status und verlinkt die `FR-ID`.
- User Stories, Bugs und Chores: nur GitHub Issues, keine Draft-Items. Akzeptanzkriterien stehen nur in User Stories.
- Quality Requirements und Constraints: nur Spezifikation. Bugs verweisen auf die verletzte User Story oder Quality Requirement.
- Offene Fragen und Ideen: nur GitHub Issues, zuerst in der Inbox ([[DR-007-inbox-als-tickets-ohne-status]]).

### Consequences

- Good: Jede Information hat eine führende Stelle.
- Bad: Backlog-Sicht und Story Map des Standards systems42 enden auf Feature-Ebene.
