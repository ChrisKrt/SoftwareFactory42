---
id: DN-001
type: deployment-node
title: Arbeitsplatz
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [deployment-node]
stereotype: host
parent:
hosts: ["[[BB-001-factory-dashboard]]", "[[BB-003-lokale-agentenruntime]]"]
connects: []
technology:
decisions: ["[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
state: target
superseded-by:
---

# Arbeitsplatz

> follows [[arc42]] (section 7)

## Purpose

Arbeitsplatz der nutzenden Person mit lokalem Checkout und Dashboard, das nur an Loopback gebunden ist. Hier laufen auch die lokalen Agenten, unter Windows mit dem Copilot SDK nativ. Mit dem Claude Agent SDK läuft dort die Implementierung in WSL2. Konkretes Laufzeit- und Installationsformat ist offen.
