---
id: EIF-002
type: external-interface
title: Copilot SDK
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[CTX-001-systemkontext-factory-dashboard]]", "[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
tags: [external-interface]
partner: GitHub Copilot SDK
tier:
short-title:
flows:
  - data: Aufgabe und benötigter Kontext
    direction: outbound
    format: Copilot SDK
  - data: KI-Antworten und Werkzeuganfragen
    direction: inbound
    format: Copilot SDK
---

# Copilot SDK

**Zweck.** KI-Unterstützung für Spezifikationsdiskussion und Refinement sowie lokale Ausführung von Planung, Implementierung und Reviews in einer Sandbox (`permissions.sandbox`).

**Datenflüsse.** [[BB-003-lokale-agentenruntime]] übergibt Aufgabe und Kontext und entscheidet über jede Werkzeuganfrage. Prompts und gelesene Inhalte gehen an GitHub Copilot, auch wenn das Modell Claude ist. Nur mit eigenem Anthropic-Schlüssel gehen sie direkt an die Anthropic API. Die GitHub-gehostete Runtime ist der spätere Cloud-Weg.

**Modell und Anmeldung.** Voreinstellung sind Modelle aus dem Copilot-Abo der angemeldeten Person, mit dem Token ihrer Anmeldung bei `gh`. Vor einem Run wird geprüft, ob das Konto das gewählte Modell nutzen darf. Wahlweise läuft Claude über den Anbietertyp `anthropic` mit eigenem API-Schlüssel, dann ohne Copilot-Inferenz (`github.capi.enabled: false`). Zugangsdaten kommen nie aus dem Repository und erreichen keine Shell-Befehle.

**Vorgaben.** Paket `@microsoft/copilot-sdk` ab Version 2, falls die Factory TypeScript nutzt. Persönliche Konfiguration wird nicht geladen, und Befehle außerhalb der Sandbox sind verboten (`allowBypass: false`). Unter Windows braucht die Sandbox Windows 11 25H2 mit KB5124010 oder 26H1 mit KB5124006, jeweils oder neuer.

**Kontext.** [[CTX-001-systemkontext-factory-dashboard]].

> [!note] Open points
> Technische Durchsetzung: [[ISS-005-machbarkeit-der-lokalen-runtime]].
