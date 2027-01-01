---
id: CON-001
type: constraint
title: Lokales Dashboard und Datenquellen
status: draft
created: 2026-12-31
updated: 2026-12-31
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [constraint]
category: technical
---

# Lokales Dashboard und Datenquellen

**Randbedingung.** Das Dashboard läuft lokal pro Person, bindet nur an Loopback und nutzt die bestehende `gh auth`-Anmeldung. Es gibt keine eigene fachliche Backlog-Datenbank. GitHub und Repository sind die jeweiligen Datenquellen.

**Herkunft.** [[SRC-001-software-factory-konzept]].

**Auswirkung.** Keine zentrale Multi-Tenant-Runtime im ersten Inkrement; [[FR-001-backlog-verwalten]] und [[FR-002-spezifikation-nutzen]] lesen die jeweiligen Originalquellen.
