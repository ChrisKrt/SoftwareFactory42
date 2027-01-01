---
id: BB-002
type: building-block
title: GitHub gehostete Agentenruntime
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [building-block]
parent:
drivers: []
decisions: []
uses: []
location:
state: target
superseded-by:
---

# GitHub gehostete Agentenruntime

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Der spätere Cloud-Weg: Die vorgesehene GitHub-gehostete Runtime führt Planung, Implementierung und Reviews für delegierte Arbeit aus.

## Interfaces

Sie liest übergebene Issue-IDs, verknüpfte Seiten der Spezifikation, Instructions/Skills und den geprüften Commit aus den Remote-Quellen; sie erstellt nach erfolgreicher Review-Schleife den finalen PR.

## Quality / Performance

Phasenspezifische minimale Rechte und read-only Reviews gemäß [[QR-001-sicherheit-und-rechte]].

## Open issues

Die technische Machbarkeit ist ungeprüft: [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76).
