---
id: EIF-003
type: external-interface
title: Claude Agent SDK
status: deprecated
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[CTX-001-systemkontext-factory-dashboard]]", "[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
tags: [external-interface]
partner: Claude Agent SDK mit Anthropic API
tier:
short-title: Claude Agent SDK
flows:
  - data: Aufgabe und benötigter Kontext
    direction: outbound
    format: Claude Agent SDK
  - data: KI-Antworten und Werkzeuganfragen
    direction: inbound
    format: Claude Agent SDK
---

# Claude Agent SDK

Entfallen mit [[DR-008-copilot-sdk-als-einziges-agenten-sdk]]. Claude läuft über [[EIF-002-copilot-sdk]].

**Zweck.** Zweiter Weg, Claude lokal für Refinement, Planung, Implementierung und Reviews einzusetzen, neben [[EIF-002-copilot-sdk]].

**Datenflüsse.** [[BB-003-lokale-agentenruntime]] übergibt Aufgabe und Kontext und entscheidet über jede Werkzeuganfrage. Prompts und gelesene Inhalte gehen an die Anthropic API.

**Anmeldung.** Anthropic-API-Schlüssel aus der Umgebung, nie aus dem Repository.

**Vorgaben.**

- Keine Einstellungsdateien laden (`settingSources: []`), auch nicht die des Repositories: Sie könnten Hooks und Freigaben mitbringen. Die Projektregeln aus `AGENTS.md` übergibt [[BB-003-lokale-agentenruntime]].
- Für Phasen mit Shell die Sandbox einschalten, Start ohne Sandbox verhindern (`failIfUnavailable: true`) und Befehle außerhalb der Sandbox verbieten (`allowUnsandboxedCommands: false`).
- Unter Windows die Implementierung nur in WSL2 ausführen. Lesende Phasen haben keine Shell und laufen auch nativ.

**Kontext.** [[CTX-001-systemkontext-factory-dashboard]].

> [!note] Open points
> Technische Durchsetzung: [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79).
