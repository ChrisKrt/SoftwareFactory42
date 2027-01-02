---
id: BB-003
type: building-block
title: Lokale Agentenruntime
status: draft
created: 2027-01-01
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [building-block]
parent:
drivers: ["[[QR-001-sicherheit-und-rechte]]"]
decisions: ["[[DR-008-copilot-sdk-als-einziges-agenten-sdk]]", "[[DR-011-rego-regeln-mit-regorus-als-webassembly]]"]
uses: ["[[EIF-002-copilot-sdk]]", "[[EIF-004-eigene-modellanbieter]]", "[[EIF-001-github]]"]
location:
state: target
superseded-by:
---

# Lokale Agentenruntime

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Führt auf dem Arbeitsplatz Planung, Implementierung und Reviews im Hintergrund aus, mit eigenem Worktree je Feature. Sie bedient auch Refinement und Spezifikationsdiskussion des Dashboards.

## Interfaces

Der Baustein bietet eine eigene, SDK-neutrale Schnittstelle (`AgentRuntime`): Phase, Worktree, Auftrag, Projektregeln, Modell und ein Rückruf für Shell-Freigaben hinein, Ergebnis und abgelehnte Aktionen heraus. Dahinter liegt [[EIF-002-copilot-sdk]], mit dem Copilot-Abo als Voreinstellung oder mit eigenem Anbieter. Kein anderer Baustein ruft das SDK direkt auf.

Die Projektregeln aus `AGENTS.md` liest das Dashboard aus dem Start-Commit und übergibt sie mit jedem Auftrag. Eine geänderte Fassung im Worktree zählt nicht. So gelten für alle Agenten eines Runs dieselben, von der Person freigegebenen Regeln. Einstellungsdateien des Repositories lädt das SDK nicht selbst.

Sie erhält denselben Auftrag wie der Cloud-Weg und nutzt nur Werkzeuge, Skills und MCP-Server, die das Repository vorgibt. Nach erfolgreicher Review-Schleife erstellt sie den PR.

## Quality / Performance

- Rechte pro Phase, Prüfung der Dateizugriffe und Shell-Bestätigung durch die Person liegen vor dem SDK. Was erlaubt ist, steht in Rego-Regeln ([[DR-011-rego-regeln-mit-regorus-als-webassembly]]). Eigene Regeln des Repositories liest das Dashboard aus dem Start-Commit, sie können nur zusätzlich verbieten. Scheitert die Auswertung, wird der Aufruf abgelehnt. Der Lauf zeigt jede Ablehnung mit ihrem Grund. Unbekannte Werkzeuganfragen werden abgelehnt.
- Die Sandbox des SDK begrenzt Shell-Befehle zusätzlich. Sie ist keine VM und kein Container. Lesende Phasen haben keine Shell und brauchen sie nicht. Ein Run enthält die Implementierung und startet deshalb nur, wenn die Sandbox verfügbar ist. Das prüft das Dashboard vor dem Start über die Schnittstelle.
- `AGENTS.md`, `.github/agents`, `.github/skills` und `factory/` sind wie Git- und Editorkonfiguration schreibgeschützt. Die Sandbox sperrt nur vorhandene Pfade und verhindert unter Windows nicht, dass ein übergeordneter Ordner umbenannt wird. Deshalb vergleicht der Baustein den geschützten Inhalt vor und nach jedem Lauf. Weicht er ab, scheitert der Run.
- Testläufe, die die Factory selbst startet, laufen in derselben Sandbox.
- Ein Run behält Anbieter und Modell. Fällt der Anbieter aus, bricht er sichtbar ab.

## Open issues

Der Nachweis der Machbarkeit ist noch unvollständig. Es fehlen Nachweise für Windows 11 auf x64 und für den Ablauf mit Planreview und zwölf Reviews.

MCP-Server und Skills des Repositories werden noch nicht geladen. [[FR-003-feature-delegieren]] verlangt sie.
