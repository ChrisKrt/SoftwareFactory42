---
id: DR-003
type: decision-record
title: Zwei Agenten-SDKs hinter eigener Schnittstelle
status: deprecated
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[BB-003-lokale-agentenruntime]]", "[[EIF-002-copilot-sdk]]", "[[EIF-003-claude-agent-sdk]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[QR-001-sicherheit-und-rechte]]", "[[FR-003-feature-delegieren]]"]
amends: []
superseded-by: ["[[DR-008-copilot-sdk-als-einziges-agenten-sdk]]"]
---

# Zwei Agenten-SDKs hinter eigener Schnittstelle

> follows [[MADR]]

Ersetzt durch [[DR-008-copilot-sdk-als-einziges-agenten-sdk]]: Das Claude Agent SDK ist nicht permissiv lizenziert.

## Context and Problem Statement

Das Konzept sieht für lokale Läufe das Copilot SDK vor, Claude kommt darin nicht vor. Die Factory soll auch Claude nutzen. Über welches SDK läuft Claude, wenn der Arbeitsplatz Windows nutzt und jede Phase technisch begrenzte Rechte braucht?

## Decision Drivers

- Rechte und Sandbox müssen technisch wirken, auch unter Windows ([[QR-001-sicherheit-und-rechte]]).
- Ein Lauf nutzt nur Vorgaben des Repositories ([[FR-003-feature-delegieren]]).
- Ein SDK soll austauschbar bleiben, ohne den Ablauf zu ändern.

## Considered Options

1. Nur Copilot SDK, Claude als Modell über einen eigenen Anthropic-Schlüssel.
2. Nur Claude Agent SDK.
3. Beide SDKs, jeweils als Anbindung hinter einer eigenen Schnittstelle.

## Decision Outcome

Gewählt: **Option 3**. Beide Anbindungen entstehen im ersten Inkrement.

- Ablauf, Rechte pro Phase und Shell-Bestätigung gehören der Factory. Die Anbindungen übersetzen sie nur in Optionen des jeweiligen SDK.
- Voreinstellung ist das Copilot SDK, weil nur dessen Sandbox nativ unter Windows läuft. Die Modelle kommen vorerst aus dem Copilot-Abo der angemeldeten Person, voreingestellt ist Copilot Fusion. Die Claude API bleibt über beide SDKs wählbar, weitere Anbieter über das Copilot SDK ([[EIF-004-eigene-modellanbieter]]).
- Mit dem Claude Agent SDK läuft die Implementierung unter Windows nur in WSL2. Lesende Phasen haben keine Shell und laufen auch nativ.
- Kein SDK lädt Einstellungsdateien selbst. Die Factory gibt beiden dieselben Projektregeln mit.
- Die Person wählt das Modell und damit die Anbindung vor dem Lauf. Ein laufender Run wechselt sie nicht, auch nicht bei Fehlern.
- Ohne wirksame Sandbox für die Implementierung startet kein Run. Das Go/No-go gilt je Anbindung und Betriebssystem ([Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79)).

### Consequences

- Good: Claude ist über beide Wege nutzbar, und kein SDK bestimmt den Ablauf.
- Good: Scheitert eine Anbindung am Go/No-go, kann die andere weiter genutzt werden.
- Bad: Zwei Anbindungen müssen getestet und aktuell gehalten werden. Beide SDKs ändern sich schnell, ihre Versionen werden daher fest vorgegeben.
- Good: Die Voreinstellung braucht keinen Anthropic-API-Schlüssel, der Verbrauch läuft über das Copilot-Abo.
- Bad: Die Claude API, und damit das Claude Agent SDK, braucht einen eigenen Schlüssel. Anthropic rechnet den Verbrauch ab.

### Confirmation

Dieselben Tests laufen gegen beide Anbindungen: abgewiesene Schreibversuche je Phase, Zugriffe außerhalb des Worktrees, Shell-Bestätigung und ignorierte persönliche Konfiguration.

## Pros and Cons of the Options

Stand der Dokumentation und Pakete: 2027-01-01. Ergebnisse aus Tests stehen in [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79).

| Kriterium | Copilot SDK 2.0.16 | Claude Agent SDK 0.3.358 |
| --- | --- | --- |
| Modelle | aus dem Copilot-Abo, Claude mit eigenem Schlüssel, weitere Anbieter | nur Claude |
| Sprachen | TypeScript, Python, Go, .NET, Java, Rust | TypeScript, Python |
| Sandbox unter Windows | nativ, ab Windows 11 25H2 mit KB5124010 oder 26H1 mit KB5124006 | nur in WSL2 |
| Umfang der Sandbox | Shell, Suche, lokale MCP-Server | nur Shell-Befehle |
| Eingebaute Dateiwerkzeuge | außerhalb der Sandbox, prüfen die Richtlinie selbst | außerhalb der Sandbox, folgen den Berechtigungsregeln |
| Ausbruch auf Anfrage des Agenten | standardmäßig aus (`allowBypass`) | standardmäßig an (`allowUnsandboxedCommands`), muss aus |
| Persönliche Konfiguration | Erkennung standardmäßig aus (`enableConfigDiscovery`) | wird ohne `settingSources` geladen |
| Reifegrad | allgemein verfügbar, Sandbox-Typen als experimentell markiert | Version 0.x |

Beide Sandboxes sind weder VM noch Container. Die Dokumentation des Claude Agent SDK nennt die Shell-Sandbox ausdrücklich keine Sicherheitsgrenze. Weil die Dateiwerkzeuge beider SDKs außerhalb der Sandbox laufen, prüft die Factory Dateizugriffe zusätzlich selbst.

Option 1 wäre weniger Aufwand, bindet die Factory aber an ein SDK. Option 2 scheidet allein aus, weil die Sandbox unter nativem Windows fehlt.

## More Information

- Copilot SDK: [eigener Schlüssel](https://github.com/github/copilot-sdk/blob/aed544f23fe2354ff69795d186b6476fe7cfcb80/docs/auth/byok.md), [TypeScript](https://github.com/github/copilot-sdk/blob/aed544f23fe2354ff69795d186b6476fe7cfcb80/nodejs/README.md), [lokale Sandbox](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/about-cloud-and-local-sandboxes), [Windows-Voraussetzungen](https://docs.github.com/en/copilot/how-tos/cloud-and-local-sandboxes/using-local-sandboxing). Die beiden Sandbox-Seiten lagen als Kopien vom Dezember und Oktober 2026 vor.
- Claude Agent SDK: [Überblick](https://code.claude.com/docs/en/agent-sdk/overview), [Berechtigungen](https://code.claude.com/docs/en/agent-sdk/permissions), [Konfigurationsquellen](https://code.claude.com/docs/en/agent-sdk/claude-code-features), [Sandbox](https://code.claude.com/docs/en/sandboxing).
