---
id: BB-003
type: building-block
title: Lokale Agentenruntime
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[ISS-005-machbarkeit-der-lokalen-runtime]]"]
tags: [building-block]
parent:
drivers: ["[[QR-001-sicherheit-und-rechte]]"]
decisions: ["[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
uses: ["[[EIF-002-copilot-sdk]]", "[[EIF-003-claude-agent-sdk]]", "[[EIF-001-github]]"]
location:
state: target
superseded-by:
---

# Lokale Agentenruntime

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Führt auf dem Arbeitsplatz Planung, Implementierung und Reviews im Hintergrund aus, mit eigenem Worktree je Feature. Sie bedient auch Refinement und Spezifikationsdiskussion des Dashboards.

## Interfaces

Der Baustein bietet eine eigene, SDK-neutrale Schnittstelle: Phase, Worktree und Auftrag hinein, Ereignisse, Ergebnis und Werkzeuganfragen heraus. Dahinter liegen zwei Anbindungen: [[EIF-002-copilot-sdk]] mit Claude als Voreinstellung und [[EIF-003-claude-agent-sdk]]. Kein anderer Baustein ruft ein SDK direkt auf.

Sie erhält denselben Auftrag wie der Cloud-Weg und nutzt nur Werkzeuge, Skills und MCP-Server, die das Repository vorgibt. Nach erfolgreicher Review-Schleife erstellt sie den PR.

## Quality / Performance

- Rechte pro Phase, Prüfung der Dateizugriffe und Shell-Bestätigung durch die Person liegen vor den Anbindungen und gelten für beide gleich. Unbekannte Werkzeuganfragen werden abgelehnt.
- Die Sandbox des gewählten SDK begrenzt Shell-Befehle zusätzlich. Sie ist keine VM und kein Container. Ist sie nicht verfügbar, startet kein Run.
- Ein Run behält seine Anbindung. Fällt sie aus, bricht er sichtbar ab.

## Open issues

Die Machbarkeit ist für beide Anbindungen ungeprüft: [[ISS-005-machbarkeit-der-lokalen-runtime]].
