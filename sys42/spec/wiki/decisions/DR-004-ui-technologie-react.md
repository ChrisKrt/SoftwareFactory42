---
id: DR-004
type: decision-record
title: UI-Technologie React
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[BB-001-factory-dashboard]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-001-lokales-dashboard-und-datenquellen]]", "[[QR-002-benutzbarkeit-und-barrierefreiheit]]"]
amends: []
superseded-by: []
---

# UI-Technologie React

> follows [[MADR]]

## Context and Problem Statement

Das Konzept lässt die UI-Technologie offen und nennt React und shadcn als mögliche Grundlagen. Womit wird das lokale Dashboard gebaut?

## Considered Options

1. React, Vite und TypeScript im Browser mit kleinem Node-Server.
2. Serverseitiges HTML mit htmx.
3. Desktop-App mit Electron.

## Decision Outcome

Gewählt: **Option 1**, weil Oberfläche, Ablauf und beide Agenten-SDKs dieselbe Sprache nutzen und Live-Ansicht und Komponentenbibliothek gut möglich sind.

### Consequences

- Good: Typen gelten vom Ablauf bis in die Oberfläche, der Server läuft ohne Build-Schritt.
- Bad: Die Oberfläche braucht einen Build und Frontend-Abhängigkeiten.
