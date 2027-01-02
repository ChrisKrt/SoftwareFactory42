---
id: DR-010
type: decision-record
title: Factory als Ordner im Repository und npm-Paket
status: draft
created: 2027-01-02
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[DR-009-systems42-methode-nicht-mitliefern]]", "[[CC-003-agentensicherheit-und-nachvollziehbarkeit]]"]
tags: [decision-record]
aliases: []
kind: architecture
decided: 2027-01-02
decision-makers: []
consulted: []
informed: []
drivers: ["[[QR-001-sicherheit-und-rechte]]", "[[CON-005-nur-permissive-lizenzen]]"]
amends: []
superseded-by: []
---

# Factory als Ordner im Repository und npm-Paket

> follows [[MADR]]

## Context and Problem Statement

Die Factory soll sich in jedes Repository einfügen lassen, neben dem Anwendungscode, und dort den Stand von `main` zeigen und verwalten. Bisher liegen ihr Code, ihre Konfiguration und die verwaltete Anwendung zusammen, weil die Factory sich selbst verwaltet. Was gehört ins verwaltete Repository, und wie kommt die Factory dorthin?

## Decision Drivers

- Neue Versionen sollen ohne Konflikte ankommen.
- Agenten, die am Anwendungscode arbeiten, dürfen die Factory nicht verändern.
- Die Pfade der Methode systems42 beginnen fest mit `sys42/`. Die Methode bleibt unverändert ([[DR-009-systems42-methode-nicht-mitliefern]]).

## Considered Options

1. Der Code der Factory liegt als Ordner in jedem Repository.
2. Die Factory kommt als npm-Paket. Im Repository liegen nur Konfiguration, Spezifikation und die festgelegte Version.
3. Die Factory kommt als Container.

## Decision Outcome

Gewählt: **Option 2**. Option 1 verlangt, den Code in jedes Repository zu kopieren und dort zu sperren. Option 3 ist umständlich, weil die Factory die Anmeldung von `gh`, lokale Worktrees und eine eigene Sandbox braucht.

| Ort | Inhalt |
| --- | --- |
| `factory/` | `factory.config.json`, eigene Rego-Regeln unter `policies/` ([[DR-011-rego-regeln-mit-regorus-als-webassembly]]), dazu `package.json` und `package-lock.json` mit der Version der Factory |
| `sys42/` | Spezifikation der Anwendung, bleibt im Wurzelverzeichnis |
| `.github/` | Vorlagen und Workflows, GitHub erwartet sie dort |

- Die Anwendung selbst muss kein Node-Projekt sein.
- Agenten dürfen `factory/` nicht ändern. Neue Versionen kommen von Dependabot oder der Person.
- Das Repository der Factory hat denselben Ordner, aber ohne Paket: Dort verwaltet die Factory sich mit dem eigenen Stand.
- Das Paket erscheint auf npmjs.com.

### Consequences

- Good: Eine neue Version ist eine geänderte Zeile und kommt als Pull Request.
- Good: Der Code der Factory liegt außerhalb der Reichweite der Agenten.
- Bad: Anpassungen je Projekt gehen nur über die Konfiguration.
- Bad: Ein Repository, das schon einen eigenen Ordner `factory/` hat, muss ihn umbenennen.

Umgesetzt ist bisher der Ort der Konfiguration samt Schutz. Installieren und Starten als Paket folgen mit [Ticket #165](https://github.com/ChrisKrt/SoftwareFactory42/issues/165) und [Ticket #166](https://github.com/ChrisKrt/SoftwareFactory42/issues/166), der Name des Pakets mit [Ticket #109](https://github.com/ChrisKrt/SoftwareFactory42/issues/109).
