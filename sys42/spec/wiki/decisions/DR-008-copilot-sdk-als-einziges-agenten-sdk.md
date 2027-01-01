---
id: DR-008
type: decision-record
title: Copilot SDK als einziges Agenten-SDK
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[BB-003-lokale-agentenruntime]]", "[[EIF-002-copilot-sdk]]", "[[EIF-004-eigene-modellanbieter]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-005-nur-permissive-lizenzen]]", "[[QR-001-sicherheit-und-rechte]]", "[[FR-003-feature-delegieren]]"]
amends: []
superseded-by: []
---

# Copilot SDK als einziges Agenten-SDK

> follows [[MADR]]

## Context and Problem Statement

[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]] sah zwei SDKs vor. Das Claude Agent SDK ist proprietär („All rights reserved“) und widerspricht damit [[CON-005-nur-permissive-lizenzen]]. Wie nutzt die Factory Claude ohne dieses SDK?

## Decision Drivers

- Nur permissive, kommerziell nutzbare Software ([[CON-005-nur-permissive-lizenzen]]).
- Rechte und Sandbox müssen technisch wirken, auch unter Windows ([[QR-001-sicherheit-und-rechte]]).
- Claude bleibt nutzbar ([[SRC-002-auftrag-zur-agentenruntime]]).

## Considered Options

1. Nur das Copilot SDK. Claude kommt als Modell aus dem Copilot-Abo oder über einen eigenen Anthropic-Schlüssel.
2. Claude Agent SDK als Zusatz, den jede Person selbst installiert.

## Decision Outcome

Gewählt: **Option 1**.

- Das Copilot SDK steht unter MIT. Für seine Laufzeit je Plattform gilt die Ausnahme in [[CON-005-nur-permissive-lizenzen]]: Die Factory gibt sie nicht weiter. Es ist die einzige Anbindung, auch für eigene Anbieter ([[EIF-004-eigene-modellanbieter]]).
- Ablauf, Rechte pro Phase und Shell-Bestätigung gehören weiter der Factory. Die Schnittstelle `AgentRuntime` bleibt, damit ein anderes SDK das Copilot SDK ersetzen kann.
- Kein SDK lädt Einstellungsdateien selbst. Projektregeln gibt die Factory mit.
- Modell und Anbieter stehen vor dem Lauf fest. Ein laufender Run wechselt sie nicht, auch nicht bei Fehlern.
- Ohne wirksame Sandbox für die Implementierung startet kein Run ([Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79)).

### Consequences

- Good: Was die Factory weitergibt, ist permissiv lizenziert.
- Bad: Release-Artefakte laufen nicht ohne Einrichtung, denn die Laufzeit des SDK kommt erst dabei über npm.
- Good: Nur eine Anbindung muss getestet und aktuell gehalten werden.
- Bad: Scheitert das Copilot SDK am Go/No-go, gibt es keine zweite Anbindung.
- Bad: Die Implementierung läuft nur, wo die Sandbox des Copilot SDK läuft. Der Weg über WSL2 mit dem Claude Agent SDK entfällt.

### Confirmation

`scripts/check-licenses.ts` läuft in der CI. Die Tests der Agentenruntime prüfen Rechte, Sandbox und Shell-Bestätigung gegen das echte SDK.

## Pros and Cons of the Options

Option 2 hielte das proprietäre SDK aus der Auslieferung heraus. Code und Tests hingen aber weiter davon ab, und es brächte nur Claude, das auch über das Copilot SDK läuft.

## More Information

- [Bedingungen des Claude Agent SDK](https://code.claude.com/docs/en/legal-and-compliance)
- Vergleich beider SDKs: [[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]
