---
id: DR-006
type: decision-record
title: Spezifikation im selben Pull Request
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CC-002-test-first-und-reviews]]", "[[RS-001-feature-vom-start-bis-zum-merge]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-002-geschutzte-integration]]"]
amends: []
superseded-by: []
---

# Spezifikation im selben Pull Request

> follows [[MADR]]

## Context and Problem Statement

Beim Umsetzen fallen fehlende Gherkin-Kriterien, Business-Invarianten und Begriffe auf. Der Weg über Inbox und Capture trägt sie erst nach dem Merge nach. Bis dahin passen Code, Test und Spezifikation nicht zusammen, und es ist unklar, ob Test oder Kriterium zuerst da war.

## Considered Options

1. Die betroffenen Seiten direkt im selben PR ändern.
2. Eine Notiz für `sys42/spec/inbox/` im selben PR ablegen.
3. Ein Folge-Issue anlegen, das die Spezifikation später anpasst.

## Decision Outcome

Gewählt: **Option 1**, für Features, Bugs und Chores. Ausgenommen sind Akzeptanzkriterien: Sie stehen nur in User Stories auf GitHub ([[DR-002-aufteilung-zwischen-spezifikation-und-github]]). Die KI schlägt die Änderung vor, die Person gibt den PR frei. Ergebnisse aus Diskussionen werden zuerst Tickets in der Inbox ([[DR-007-inbox-als-tickets-ohne-status]]).

### Consequences

- Good: Code, Test und Spezifikation kommen gemeinsam auf `main`.
- Good: Die Reihenfolge ist eindeutig: erst das Kriterium, dann der Test, dann der Code.
- Bad: Neue Akzeptanzkriterien trägt die Person in der Story nach, sie liegen nicht im PR.
- Bad: Ein Agent könnte ein Qualitätsszenario an seinen Code anpassen. Deshalb vergleicht die Factory die Seiten selbst und stellt geänderte und entfernte Szenarien im PR voran.
