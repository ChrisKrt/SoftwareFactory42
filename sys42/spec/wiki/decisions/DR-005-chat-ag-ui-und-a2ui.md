---
id: DR-005
type: decision-record
title: Chat mit AG-UI und A2UI
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[BB-001-factory-dashboard]]", "[[RS-002-ticket-refinen-und-spezifikation-diskutieren]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-001-lokales-dashboard-und-datenquellen]]", "[[QR-002-benutzbarkeit-und-barrierefreiheit]]"]
amends: []
superseded-by: []
---

# Chat mit AG-UI und A2UI

> follows [[MADR]]

## Context and Problem Statement

Der Chat soll Antworten und Werkzeugaufrufe der KI live zeigen und Entscheidungen als Formular anbieten. Welche Protokolle verbinden Oberfläche und Agentenruntime?

## Considered Options

1. AG-UI für den Ablauf, A2UI für Formulare, beides in eigener Oberfläche.
2. Nur eigene Ereignisse.
3. Eine fertige Chat-Oberfläche wie CopilotKit.

## Decision Outcome

Gewählt: **Option 1**. Beide Agenten-SDKs liefern ihre Ereignisse über eine gemeinsame Schnittstelle, der Server übersetzt sie nach AG-UI. Formulare reisen darin als A2UI-Nachricht. Kontext, Refinement und Freigaben folgen den Regeln der Factory, deshalb ist die Oberfläche selbst gebaut.

### Consequences

- Good: Andere Clients mit AG-UI können den Chat nutzen, die Runtime bleibt austauschbar.
- Good: Die KI liefert nur Daten aus einem festen Katalog von Bausteinen, keinen ausführbaren Code.
- Bad: A2UI ist jung, seine Bibliotheken können sich noch stark ändern. Ohne gültiges Formular bleibt der Chat als Text nutzbar.
