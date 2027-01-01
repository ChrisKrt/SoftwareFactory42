---
id: EIF-002
type: external-interface
title: Copilot SDK
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [external-interface]
partner: GitHub Copilot SDK
tier:
short-title:
flows:
  - data: Aufgabe und benötigter Kontext
    direction: outbound
    format: Copilot SDK
  - data: KI-Antworten
    direction: inbound
    format: Copilot SDK
---

# Copilot SDK

**Zweck.** KI-Unterstützung für Spezifikationsdiskussion und Refinement sowie lokale Ausführung von Planung, Implementierung und Reviews in einer Sandbox (`permissions.sandbox`).

**Datenflüsse.** Die Oberfläche übermittelt Aufgaben und benötigten Kontext an das SDK und zeigt Antworten. Die GitHub-gehostete Runtime ist der spätere Cloud-Weg.

**Kontext.** [[CTX-001-systemkontext-factory-dashboard]].

> [!note] Open points
> Konkrete SDK- und Authentifizierungsintegration ist noch auszuarbeiten.
