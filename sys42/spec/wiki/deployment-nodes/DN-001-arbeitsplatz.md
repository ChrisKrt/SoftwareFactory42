---
id: DN-001
type: deployment-node
title: Arbeitsplatz
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [deployment-node]
stereotype: host
parent:
hosts: ["[[BB-001-factory-dashboard]]", "[[BB-003-lokale-agentenruntime]]"]
connects: []
technology:
decisions: ["[[DR-008-copilot-sdk-als-einziges-agenten-sdk]]"]
state: target
superseded-by:
---

# Arbeitsplatz

> follows [[arc42]] (section 7)

## Purpose

Arbeitsplatz der nutzenden Person mit lokalem Checkout und Dashboard, das nur an Loopback gebunden ist. Hier laufen auch die lokalen Agenten, unter Windows nativ. Konkretes Laufzeit- und Installationsformat ist offen.

Die Versionen von Node (`.node-version`) und npm (`packageManager` in `package.json`) sind festgelegt, die CI nutzt genau diese. Ob sie veraltet sind, prüft täglich ein Workflow. Abhängigkeiten und GitHub Actions aktualisiert Dependabot täglich per Pull Request.
