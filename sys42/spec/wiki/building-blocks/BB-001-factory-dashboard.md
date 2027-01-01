---
id: BB-001
type: building-block
title: Factory Dashboard
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [building-block]
parent:
drivers: []
decisions: ["[[DR-004-ui-technologie-react]]", "[[DR-005-chat-ag-ui-und-a2ui]]"]
uses: ["[[BB-003-lokale-agentenruntime]]", "[[EIF-001-github]]"]
location: apps/dashboard
state: target
superseded-by:
---

# Factory Dashboard

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Das lokale Dashboard bietet die tägliche Oberfläche für Inbox, Backlog, Spezifikation, Refinement, Dispatch und Run-Status. Der Aufbau folgt VS Code: Navigation links, Dokument in der Mitte, Chat rechts.

## Interfaces

Es nutzt [[EIF-001-github]], den lokalen Repository-Checkout und für alle KI-Funktionen [[BB-003-lokale-agentenruntime]]. Es ist nicht die fachliche Datenquelle.

## Quality / Performance

Loopback-Bindung und bestehende `gh auth` gemäß [[CON-001-lokales-dashboard-und-datenquellen]]; Benutzbarkeit gemäß [[QR-002-benutzbarkeit-und-barrierefreiheit]].

## Open issues

Konkrete Zugriffsgrenzen sind offen.
