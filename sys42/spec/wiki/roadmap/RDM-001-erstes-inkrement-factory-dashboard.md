---
id: RDM-001
type: roadmap-entry
title: Erstes Inkrement Factory Dashboard
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [roadmap-entry]
kind: deliverable
release-key:
target-date:
responsible:
targets:
  - to: "[[FR-001-backlog-verwalten]]"
  - to: "[[FR-002-spezifikation-nutzen]]"
  - to: "[[FR-003-feature-delegieren]]"
  - to: "[[FR-004-runs-und-ergebnisse-verfolgen]]"
uses: ["[[RES-001-team-und-werkzeuge]]"]
---

# Erstes Inkrement Factory Dashboard

**Liefergegenstand.** Eigenständiges Dashboard für die Factory selbst und genau ein GitHub Project: Backlog bearbeiten, Spezifikation nutzen, Features lokal ausführen und Ergebnisse verfolgen. Claude ist über beide Anbindungen aus [[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]] nutzbar. „An Cloud delegieren“ aus [[FR-003-feature-delegieren]] gehört nicht zu diesem Inkrement.

**Voraussetzungen.** [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79) ist das harte Go/No-go für den lokalen Weg. [[ISS-003-github-konfiguration]] und [Ticket #77](https://github.com/ChrisKrt/SoftwareFactory42/issues/77) sind zu prüfen. [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76) blockiert nur die spätere Cloud-Delegation, nicht dieses Inkrement.

**Termin und Verantwortung.** Noch nicht festgelegt. ATIF und Open Factory Spec nur bei einfacher Integration ohne nennenswerten Zusatzaufwand; ansonsten außerhalb des MVP.
