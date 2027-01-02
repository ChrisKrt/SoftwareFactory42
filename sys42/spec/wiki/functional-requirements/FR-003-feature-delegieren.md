---
id: FR-003
type: functional-requirement
title: Feature delegieren
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: []
tags: [functional-requirement]
stereotype: prose
level: feature
parent: []
implemented-by: ["[[BB-001-factory-dashboard]]", "[[BB-002-github-gehostete-agentenruntime]]", "[[BB-003-lokale-agentenruntime]]"]
priority: Must
lane: backbone
order:
goal: ["[[GOAL-001-vision-software-factory]]"]
delivery:
delivery-checked:
---

# Feature delegieren

## Rationale

Ein Feature soll mit seinem gesamten Story-Kontext kontrolliert bearbeitet werden.

## Requirement

Eine Person wählt ein Feature mit Child-Stories und startet die Bearbeitung mit „Lokal ausführen“ (ein Modell über das Copilot SDK nach [[DR-008-copilot-sdk-als-einziges-agenten-sdk]], Sandbox, bestätigte Shell-Befehle; erstes Inkrement) oder „An Cloud delegieren“ (später). Vor dem Dispatch prüft das Dashboard den lokalen `main`-Stand; ein veralteter oder dirty Checkout blockiert. Pull und Bereinigung erfolgen durch die Person.

Beim Start wählt die Person den Umfang der Planung: Plan und Planreview, nur Plan oder keines von beiden. Die Voreinstellung steht in der Konfiguration des Repositories und lautet zunächst Plan und Planreview. Test first, Reviews, Sandbox und menschliche Freigabe lassen sich nicht überspringen.

Beim Start wählt die Person auch das Modell. Es gilt für alle Phasen des Runs, unabhängig vom Modell des Chats.

Ein einzelner Bug wird ebenso gestartet, ohne eigenes Feature. Der Start setzt nur den Bug auf `Doing`. Gemessen wird er an den Kriterien der User Stories und den Qualitätsszenarien, die er als verletzt nennt; ohne solchen Verweis lehnt das Dashboard den Start ab. Bevor Produktcode entsteht, muss mindestens einer dieser Tests fehlschlagen. Gates, Rechte und Reviews sind dieselben wie beim Feature, der Pull Request folgt der Vorlage für Bugs und der Commit heißt `fix(#Bug)` nach [[CON-004-ein-commit-je-story]].

Auch ein einzelner Chore wird so gestartet, sobald er seine automatisierte Verifikation nennt. Er bekommt keine neuen Akzeptanztests. Stattdessen müssen die Tests schon vor der Änderung bestehen, jeder davon danach weiter bestehen und bestehende Testdateien unverändert bleiben; sonst entsteht kein Pull Request. Reviews werten jede Verhaltensänderung als Blocker. Der Pull Request folgt der Vorlage für Chores, der Commit heißt `chore(#Chore)`.

Der Start setzt Parent und startbereite Child-Stories auf `Doing` und ist der handelnden Person zugeordnet. Übergeben werden Issue-IDs, verknüpfte Seiten der Spezifikation, Repository-Instructions/Skills und der geprüfte `main`-Commit. Instructions und Skills stammen aus diesem Commit, nicht aus dem Worktree. Agenten lesen die Quellen selbst und nutzen nur, was das Repository vorgibt. Ein benötigtes, nicht verfügbares Tool führt zu einem sichtbaren Abbruch.

## Hierarchy

- **Parent:** see `parent:`.
- Konkrete Start- und Fehlerinteraktionen werden als GitHub User Stories spezifiziert.

> [!note] Open points
> Die technische Durchsetzbarkeit ist ein Go/No-go: [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79) (lokal), [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76) (Cloud). Fehlerbehandlung bei teilweisem Statuswechsel ist noch zu klären.
