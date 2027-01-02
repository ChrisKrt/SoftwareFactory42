---
id: QR-001
type: quality-requirement
title: Sicherheit und Rechte
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [quality-requirement]
dimensions: [secure]
priority: must
testable: false
---

# Sicherheit und Rechte

**Szenario.** Ein Agent arbeitet in Planung, Implementierung oder Review. Issue- und Project-Schreibzugriffe müssen in diesen Phasen technisch verhindert werden; Review-Agenten arbeiten read-only. Kein Agent ändert Git-, Editor- oder Agentenkonfiguration, weil sie später außerhalb der Sandbox wirkt. Dazu gehören Regeln, Agenten und Skills des Projekts und der Ordner `factory/` ([[DR-010-factory-als-ordner-und-npm-paket]]). Alle Agenten eines Runs erhalten die Regeln vom Start-Commit. Fehlende Durchsetzung blockiert den betroffenen Ausführungsweg.

**Prüfung.** Pro Phase nachweisen, dass ein unautorisierter Schreibversuch abgewiesen wird; die konkrete Testumgebung ist noch zu bestimmen. Gilt für [[FR-003-feature-delegieren]] und [[CC-003-agentensicherheit-und-nachvollziehbarkeit]].

**Offen.** Weitere messbare Sicherheitsziele: [Ticket #78](https://github.com/ChrisKrt/SoftwareFactory42/issues/78); Runtime-Fähigkeiten: [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79) (lokal), [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76) (Cloud).
