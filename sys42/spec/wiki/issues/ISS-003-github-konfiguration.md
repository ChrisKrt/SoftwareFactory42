---
id: ISS-003
type: issue
title: GitHub Konfiguration
status: in-progress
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
resolved: null
---

# GitHub Konfiguration

**Offen.** Unterstützt das Ziel-Repository die benötigten Issue Types, Parent-/Child-Beziehungen und Project-Felder für Status, Iteration und Zuordnung?

**Betrifft.** [[FR-001-backlog-verwalten]], [[CC-001-ticketlebenszyklus]].

**Kontext.** Die konkrete GitHub-Organisation und ihr Project sind noch nicht validiert.

**Vorgehen.** Im Zielsystem prüfen. Sind Issue Types nicht verfügbar, Labels als Ersatz verwenden; kein zweites Backlog aufbauen.

**Zwischenstand (2027-01-01).**

- **Issue Types:** verfügbar. Auch persönliche Konten verwalten eigene Typen, bis zu 25, und jedes Repository des Kontos erbt sie ([Doku](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-types)). `Feature` und `Bug` sind vorhanden, `User Story` und `Chore` muss der Kontoinhaber noch anlegen. Labels als Ersatz sind nicht nötig.
- **Project über die API:** Die Endpunkte für Projects eines persönlichen Kontos nehmen weder Tokens einer GitHub App noch fein abgestufte persönliche Tokens an ([Doku](https://docs.github.com/en/enterprise-server@3.22/rest/projects/projects)). Project-Felder muss das Dashboard deshalb über die `gh`-Anmeldung der Person mit dem Scope `project` schreiben, nicht über die Identität des Agenten.
- **Noch zu prüfen:** Parent-/Child-Beziehungen sowie die Felder für Status, Iteration und Zuordnung, sobald das Project angelegt ist.

**Ergebnis.** Offen, bis die Issue Types und das Project angelegt und geprüft sind.
