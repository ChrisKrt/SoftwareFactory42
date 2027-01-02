---
id: DR-011
type: decision-record
title: Rego-Regeln mit Regorus als WebAssembly
status: draft
created: 2027-01-02
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[BB-003-lokale-agentenruntime]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-02
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-005-nur-permissive-lizenzen]]", "[[QR-001-sicherheit-und-rechte]]"]
amends: []
superseded-by: []
---

# Rego-Regeln mit Regorus als WebAssembly

> follows [[MADR]]

## Context and Problem Statement

Die Rechte der Agenten sollen in Rego stehen, damit die Person sie ohne Programmierung ändern kann ([Ticket #100](https://github.com/ChrisKrt/SoftwareFactory42/issues/100)). Womit wertet die Factory die Regeln aus, unter Linux und Windows, auch auf ARM, und so, dass sie das Ergebnis weitergeben darf?

## Decision Drivers

- Nur permissive Lizenzen ([[CON-005-nur-permissive-lizenzen]]).
- Jeder Werkzeugaufruf wird geprüft, die Auswertung muss also schnell sein.
- Ein Fehler in der Auswertung darf nichts erlauben ([[QR-001-sicherheit-und-rechte]]).

## Considered Options

1. Regorus als WebAssembly, selbst gebaut.
2. OPA-CLI als eigener Prozess.
3. npm-Paket `@open-policy-agent/opa-wasm`.

## Decision Outcome

Gewählt: **Option 1**, in `packages/policy-engine`. Die Grundregeln stehen in `packages/agent-runtime/rules/factory.rego`.

- Eine dünne Anbindung in Rust baut auf einer festen Version von Regorus auf. Enthalten ist nur, was die Regeln brauchen, ohne Zeit, Zufall und HTTP.
- Das Modul hat keine Importe. Es erreicht weder Dateien noch Netz noch Uhr.
- `regorus.wasm` ist eingecheckt. Wer die Factory nutzt, braucht kein Rust. Der Workflow `regorus.yml` baut die Datei neu und schlägt fehl, wenn sie abweicht.
- Rechenschritte und Speicher (64 MB) sind begrenzt. Gezählt werden Schritte statt Zeit, damit auf jedem Rechner dieselbe Grenze gilt.
- Regeln eines Repositories liegen unter `factory/policies/` und kommen aus dem Start-Commit. Sie laufen in einer eigenen Auswertung und liefern nur Ablehnungen. So können sie nichts erlauben, was die Factory verbietet.
- Vor dem Laden prüft die Factory die Prüfsumme. Jeder Fehler wirft, und der Aufrufer wertet ihn als Ablehnung.

### Consequences

- Good: eine Datei für alle Plattformen, kein eigener Prozess.
- Good: Alle ausgelieferten Bausteine sind permissiv. Ihre Lizenztexte stehen in `THIRD-PARTY.txt`.
- Bad: Dependabot schlägt neue Versionen von Regorus und Rust vor, aber `regorus.wasm` samt Prüfsumme muss die Person danach selbst ersetzen. Bis dahin schlägt `regorus.yml` fehl und bietet die neue Datei als Artefakt an.
- Bad: Die Auswertung läuft im Prozess der Factory. Ein einzelner eingebauter Rechenschritt, etwa mit riesigen Zahlen, lässt sich nicht unterbrechen. Vertretbar, weil die Person Regeln mit dem Merge freigibt.
- Bad: Ein vertipptes Feld in einer Regel meldet Rego nicht. Die Regel greift dann nie.

### Confirmation

Am 2027-01-02 ergaben zwei Läufe der CI bitgenau dieselbe Datei (1,3 MB). Die Tests des Pakets bestanden unter Linux x64, Windows x64 und Windows ARM64. Eine Prüfung dauerte auf dem Arbeitsplatz rund 1 ms.

## Pros and Cons of the Options

Option 2 enthält mit `golang-lru` Code unter MPL-2.0 und braucht je Plattform ein eigenes Programm. Option 3 hatte sein letztes Release im November 2024.
