---
id: CTX-001
type: context
title: Systemkontext Factory Dashboard
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [context]
kind: business
diagram: generated
---

# Systemkontext Factory Dashboard

**Im Scope.** Eigenständiges lokales Dashboard für die tägliche Arbeit an genau einem Factory-GitHub-Project: Inbox, Backlog, Spezifikation, Refinement, Delegation und Ergebnisübersicht.

**Außerhalb.** GitHub-Organisationsverwaltung und Project-Schema, eigene fachliche Backlog-Datenbank, automatische Merges und eine allgemeine Multi-Tenant-Plattform. Plugin-Architektur und Microfrontends sind keine Factory-Anforderung.

**Schnittstellen.** [[EIF-001-github]] für Project, Issues, Repository, Runs und PRs; [[EIF-002-copilot-sdk]] und [[EIF-003-claude-agent-sdk]] für lokale KI-Unterstützung; [[EIF-004-eigene-modellanbieter]] auf Wunsch der Person. Die Spezifikation liegt als Markdown im lokalen Repository; Agenten lesen die Quellen lokal (erster Weg) oder in der Cloud (später).

**Nutzende.** [[STK-001-verantwortliche-entwickelnde-person]].

> [!note] Open points
> GitHub-Fähigkeiten und Runtime sind zu prüfen: [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76), [[ISS-003-github-konfiguration]].
