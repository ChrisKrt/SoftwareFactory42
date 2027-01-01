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

**Datenflüsse.** [[BB-003-lokale-agentenruntime]] übergibt Aufgabe und Kontext und entscheidet über jede Werkzeuganfrage. Prompts und gelesene Inhalte gehen an GitHub Copilot, auch wenn das Modell Claude ist. Nur mit einem eigenen Anbieter gehen sie direkt an diesen ([[EIF-004-eigene-modellanbieter]]). Die GitHub-gehostete Runtime ist der spätere Cloud-Weg.

**Modell und Anmeldung.** Modelle kommen aus dem Copilot-Abo der angemeldeten Person, mit dem Token ihrer Anmeldung bei `gh`. Voreinstellung ist Copilot Fusion in der Stufe Standard: GitHub wählt je Anfrage ein Modell, und die Antwort nennt es. Die Auswahl zeigt alle Modelle des Kontos, gesperrte mit Grund. Vor einem Run wird geprüft, ob das Konto das gewählte Modell nutzen darf. Fehlt es, gibt es keinen stillen Ersatz. Mit einem eigenen Anbieter läuft das SDK ohne Copilot-Inferenz (`github.capi.enabled: false`). Zugangsdaten kommen nie aus dem Repository und erreichen keine Shell-Befehle.

**Vorgaben.** Paket `@microsoft/copilot-sdk` ab Version 2, falls die Factory TypeScript nutzt. Persönliche Konfiguration wird nicht geladen, und Befehle außerhalb der Sandbox sind verboten (`allowBypass: false`). Unter Windows braucht die Sandbox Windows 11 25H2 mit KB5124010 oder 26H1 mit KB5124006, jeweils oder neuer.

**Ergebnisse nach Schema.** Nicht jedes Modell hält ein JSON Schema von sich aus ein, Fusion High und Max lehnen es ab. Die Factory prüft jedes Ergebnis selbst und lässt es höchstens zweimal berichtigen. Danach scheitert der Auftrag sichtbar.

**Kontext.** [[CTX-001-systemkontext-factory-dashboard]].

> [!note] Open points
> Technische Durchsetzung: [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79).
