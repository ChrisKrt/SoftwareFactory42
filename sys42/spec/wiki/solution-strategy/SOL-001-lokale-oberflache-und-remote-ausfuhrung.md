---
id: SOL-001
type: solution-strategy
title: Lokale Oberfläche, lokale und Cloud Ausführung
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [solution-strategy]
drivers: []
decisions: ["[[DR-001-manuelle-integration-geschutzter-pull-requests]]", "[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
state: target
superseded-by:
---

# Lokale Oberfläche, lokale und Cloud Ausführung

> follows [[arc42]] (section 4)

## Strategy

- [[CON-001-lokales-dashboard-und-datenquellen]] → lokales Dashboard statt eigener Backlog-Persistenz.
- [[FR-003-feature-delegieren]] → zuerst lokale Ausführung (Worktree je Feature, Sandbox, bestätigte Shell-Befehle), später Delegation an die Cloud; Machbarkeit ist je Weg ein Go/No-go.
- [[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]] → Claude läuft über das Copilot SDK oder das Claude Agent SDK. Rechte und Ablauf liegen davor in der Factory.
- Agenten nutzen nur, was das Repository vorgibt. CVE-Scans und Dependency-Track laufen in der Pipeline.
- Das Dashboard wird selbst gebaut; das Dashboard des Standards systems42 dient nur zur Orientierung.
- [[CON-002-geschutzte-integration]] → Agenten-Reviews vor PR, menschliche Freigabe und manueller Merge.
- Gemeinsame Begriffe und stabile Links verbinden Spezifikation, Tickets, Tests und PRs. Konkrete Modulaufteilung ist noch kein implementierter Ist-Zustand.
- Domain-driven Design, Information Hiding und geringe Kopplung leiten die fachliche Struktur; ein Bounded Context soll möglichst einem eigenständigen Modul entsprechen. Rollenbasierte Personas erhalten Zugriff über Berechtigungen, nicht über Rollen im Frontend.
- Plugin-Architektur, Microfrontends, Module Federation und Backend-for-Frontend werden nur bei projektspezifischem Bedarf entschieden und nicht als Factory-Anforderung vorausgesetzt.
