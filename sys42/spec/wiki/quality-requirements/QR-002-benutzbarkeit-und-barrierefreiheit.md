---
id: QR-002
type: quality-requirement
title: Benutzbarkeit und Barrierefreiheit
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [quality-requirement]
dimensions: [usable]
priority: should
testable: false
---

# Benutzbarkeit und Barrierefreiheit

**Ziel.** Die tägliche Arbeit soll über eine tablet-first gestaltete, zugängliche Oberfläche möglich sein. UI/UX und Accessibility werden in geeigneten Reviews berücksichtigt.

**Scenario (Q42 quality scenario).** Pull Request im schmalen Fenster prüfen

> follows [[Q42]]

- **Source.** [[STK-001-verantwortliche-entwickelnde-person]]
- **Stimulus.** öffnet die Änderungen eines Pull Requests
- **Environment.** 1024 Pixel breites Fenster, Seitenleiste und Chat offen
- **Response.** Review-Knopf und Diff bleiben benutzbar
- **Measure.** Der Review-Knopf ist ganz zu sehen, der Diff ist mindestens 280 Pixel breit

**Offen.** Ein konkreter Accessibility-Standard, weitere Nutzungsszenarien und Schwellenwerte für die ganze Oberfläche sind nicht entschieden. `testable` bleibt deshalb `false`: [Ticket #78](https://github.com/ChrisKrt/SoftwareFactory42/issues/78).
