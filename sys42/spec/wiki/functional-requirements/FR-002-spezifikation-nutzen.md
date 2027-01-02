---
id: FR-002
type: functional-requirement
title: Spezifikation nutzen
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

# Spezifikation nutzen

## Rationale

Das Team benötigt eine gemeinsame und zugängliche Wissensgrundlage.

## Requirement

Das Dashboard zeigt und durchsucht die Spezifikation und ermöglicht die Diskussion mit KI über das Copilot SDK. Der Chat ist dauerhaft sichtbar und nicht an ein Kapitel gebunden: Die geöffnete Seite, das geöffnete Ticket und markierte Zeilen gehören automatisch zum Kontext, weitere Seiten und Tickets lassen sich anhängen. Die Ansicht bestimmt auch den voreingestellten Agenten, und jede behält ihre Gespräche und die nicht abgeschickte Eingabe. Das Modell ist im Chat wählbar und gilt ab der nächsten Antwort. Jede Antwort nennt Agent und Modell. Systemweite Anforderungen, Architektur und Glossar liegen im Repository; Story-Scope und Akzeptanzkriterien bleiben in GitHub Issues.

## Hierarchy

- **Parent:** see `parent:`.
- Konkrete Interaktionen werden als GitHub User Stories spezifiziert.

> [!note] Open points
> Einzelheiten der Suche sind noch zu spezifizieren. Ablauf der Diskussion: [[RS-002-ticket-refinen-und-spezifikation-diskutieren]].
