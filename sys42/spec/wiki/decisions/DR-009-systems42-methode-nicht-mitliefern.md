---
id: DR-009
type: decision-record
title: systems42-Methode nicht mitliefern
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[DR-002-aufteilung-zwischen-spezifikation-und-github]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-01
decision-makers: []
consulted: []
informed: []
drivers: ["[[CON-005-nur-permissive-lizenzen]]"]
amends: []
superseded-by: []
---

# systems42-Methode nicht mitliefern

> follows [[MADR]]

## Context and Problem Statement

Die Factory arbeitet nach systems42, und andere sollen sie als Release-Artefakt beziehen können. Die Dateien der Methode unter `sys42/method/` stehen unter CC BY-SA 4.0, ihre Skripte unter MIT. CC BY-SA ist nicht permissiv. Gehören diese Dateien ins Artefakt, und wohin kommen eigene Anpassungen?

Nach der Methode zu arbeiten braucht keine Lizenz. Nur das Weitergeben ihrer Dateien ist an Bedingungen geknüpft.

| Ordner | Inhalt | Lizenz |
| --- | --- | --- |
| `sys42/method/` | Regelwerk, Vorlagen, Prüfskripte von systems42 | CC BY-SA 4.0, Skripte MIT |
| `sys42/custom/` | eigene Anpassungen; die mitgelieferten READMEs gehören zu systems42 | eigene, READMEs CC BY-SA 4.0 |
| `sys42/spec/` | eigene Spezifikation, auch wenn sie nach den Vorlagen geschrieben ist | eigene |

## Decision Drivers

- Release-Artefakte so eindeutig lizenziert wie möglich ([[CON-005-nur-permissive-lizenzen]]).
- Updates der Methode sollen ohne Konflikte mit eigenen Anpassungen möglich bleiben.

## Considered Options

1. Methode nicht mitliefern. Projekte installieren sie direkt von systems42.
2. Methode unverändert und getrennt mitliefern, mit Namensnennung und Lizenz.
3. Methode anpassen und mitliefern.

## Decision Outcome

Gewählt: **Option 1**.

- `sys42/method/` gehört nicht ins Release-Artefakt. Im Repository der Factory bleibt der Ordner unverändert liegen, `NOTICE` nennt Herkunft und Lizenz.
- Eigene Regeln stehen nur in `sys42/custom/conventions.md`, nie in `sys42/method/`.
- Die Factory lädt zur Laufzeit nichts aus `sys42/method/`. Sie kennt nur den Aufbau und liest `sys42/spec/` und `sys42/custom/` im jeweiligen Projekt.

### Consequences

- Good: Das Artefakt enthält keine Dateien unter CC BY-SA.
- Good: Die Methode lässt sich aktualisieren, ohne eigene Regeln zu überschreiben.
- Bad: Ein neues Projekt muss systems42 zusätzlich einrichten. Ob die Factory das anstößt, ist offen.

### Confirmation

Vor einem Release prüft die Person, dass `sys42/method/` im Artefakt fehlt. Am 2027-01-01 stimmten alle 169 Dateien des Ordners mit den Prüfsummen in `install-manifest.json` überein.

## Pros and Cons of the Options

Option 2 ist erlaubt, auch kommerziell, bringt aber eine nicht permissive Lizenz ins Artefakt. Option 3 verlangt zusätzlich, Änderungen zu kennzeichnen und die geänderte Fassung unter CC BY-SA 4.0 oder einer kompatiblen Lizenz weiterzugeben.

## More Information

- Lizenz der Methode: `sys42/method/LICENSE`
- Einschätzung ohne Rechtsberatung, vor dem ersten Release rechtlich prüfen lassen.
