---
id: DR-001
type: decision-record
title: Manuelle Integration geschützter Pull Requests
status: draft
created: 2026-12-31
updated: 2026-12-31
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [decision-record]
aliases: []
kind: architecture
decided:
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-002-geschutzte-integration]]"]
amends: []
superseded-by: []
---

# Manuelle Integration geschützter Pull Requests

> follows [[MADR]]

## Kontext

Agenten erstellen Änderungen; eine verantwortliche Person muss die Integration kontrollieren. Die Arbeitsweise betrifft Branch-Schutz, PR-Erstellung und CI.

## Möglichkeiten

- Manueller PR-Merge nach menschlicher Freigabe und erforderlichen Checks.
- Automatischer Merge nach erfolgreichen Prüfungen.

## Entscheidung

Es gibt keinen automatischen Merge. Die Integration erfolgt nach mindestens einer menschlichen Freigabe und grünen erforderlichen Checks manuell per Rebase-and-merge. Squash-Merge ist nicht vorgesehen.

## Folgen

- Menschen behalten die Integrationsentscheidung; Branch-Schutz und CI müssen sie absichern.
- Die Integration benötigt eine bewusste menschliche Aktion.

**Offen.** Das genaue Datum der ursprünglichen Entscheidung und die vollständige Abwägung sind nicht dokumentiert.
