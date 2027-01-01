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
uses: ["[[EIF-002-copilot-sdk]]", "[[EIF-003-claude-agent-sdk]]", "[[EIF-004-eigene-modellanbieter]]", "[[EIF-001-github]]"]
location:
state: target
superseded-by:
---

# Lokale Agentenruntime

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Führt auf dem Arbeitsplatz Planung, Implementierung und Reviews im Hintergrund aus, mit eigenem Worktree je Feature. Sie bedient auch Refinement und Spezifikationsdiskussion des Dashboards.

## Interfaces

Der Baustein bietet eine eigene, SDK-neutrale Schnittstelle (`AgentRuntime`): Phase, Worktree, Auftrag, Modell und ein Rückruf für Shell-Freigaben hinein, Ergebnis und abgelehnte Aktionen heraus. Dahinter liegen zwei Anbindungen: [[EIF-002-copilot-sdk]] mit dem Copilot-Abo als Voreinstellung und [[EIF-003-claude-agent-sdk]]. Kein anderer Baustein ruft ein SDK direkt auf.

Beide Anbindungen erhalten dieselben Projektregeln: Der Baustein liest `AGENTS.md` aus dem Worktree und gibt sie weiter. Einstellungsdateien des Repositories lädt kein SDK selbst.

Sie erhält denselben Auftrag wie der Cloud-Weg und nutzt nur Werkzeuge, Skills und MCP-Server, die das Repository vorgibt. Nach erfolgreicher Review-Schleife erstellt sie den PR.

## Quality / Performance

- Rechte pro Phase, Prüfung der Dateizugriffe und Shell-Bestätigung durch die Person liegen vor den Anbindungen und gelten für beide gleich. Unbekannte Werkzeuganfragen werden abgelehnt.
- Die Sandbox des gewählten SDK begrenzt Shell-Befehle zusätzlich. Sie ist keine VM und kein Container. Lesende Phasen haben keine Shell und brauchen sie nicht. Ein Run enthält die Implementierung und startet deshalb nur, wenn die Sandbox verfügbar ist. Das prüft das Dashboard vor dem Start über die Schnittstelle.
- Testläufe, die die Factory selbst startet, laufen in derselben Sandbox.
- Ein Run behält seine Anbindung und sein Modell. Fällt sie aus, bricht er sichtbar ab.

## Open issues

Der Nachweis der Machbarkeit ist noch unvollständig: [[ISS-005-machbarkeit-der-lokalen-runtime]].

MCP-Server und Skills des Repositories werden noch nicht geladen. [[FR-003-feature-delegieren]] verlangt sie.
