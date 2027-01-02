---
id: CC-002
type: crosscutting-concept
title: Test first und Reviews
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [crosscutting-concept]
category:
applies-to: []
drivers: []
decisions: ["[[DR-006-spezifikation-im-selben-pull-request]]"]
state: target
superseded-by:
---

# Test first und Reviews

> follows [[arc42]] (section 8)

## Concept

**Test-first.** Vor dem ersten Produktcode ist jedes Story-Akzeptanzkriterium einem ausführbaren automatisierten Test zugeordnet und dieser ausgeführt. Fachlich erwartetes Fail ist erlaubt; technische Ausführbarkeit ist Pflicht. Vor PR-Abschluss müssen erforderliche Tests bestehen.

**Kriterium vor Test vor Code.** Akzeptanzkriterien stehen nur in User Stories, nie auf Feature-Seiten der Spezifikation. Fehlt einer Story ein Kriterium, legt der Implementierungsagent es der Person vor. Stimmt sie zu, gilt es im Run, und sie trägt es in der Story nach. Fehlt der Spezifikation ein Qualitätsszenario, eine Business-Invariante oder ein Begriff, ergänzt der Agent sie zuerst, schreibt dann den Test und danach den Code. Alles liegt im selben PR. Bestehendes ändert er nur, wenn Ticket oder Person es verlangen.

**Bugs.** Jeder Bug verletzt eine User Story, eine Qualitätsanforderung (`QR-*`) oder beides und verweist darauf. Schlug kein bestehendes Kriterium fehl, kommt ein neues hinzu: ein Akzeptanzkriterium an der Story oder ein messbares Qualitätsszenario auf der Seite `QR-*`. Passt nichts, entscheidet die Person, ob eine Story oder Qualitätsanforderung fehlt.

**Review.** Pro codeverändernder Feature-, Bug- oder Chore-Änderung laufen je Runde zwölf read-only Review-Agenten gegen denselben Branch-Stand: elf parallel, Security/Trust zuletzt. Findings werden zugeordnet, nur der Implementierungsagent behebt sie; anschließend beginnt eine vollständige neue Runde. Es gibt keine feste Rundengrenze. Bei Stagnation oder Tool-Fehler erfolgt ein Handoff. Security-Blocker verhindern den finalen PR. Reine Dokumentations- und Metadatenänderungen erhalten passende Prüfungen.

Die Linsen sind Verhalten und Schnittstellen, betroffene Aufrufer, Design und Komplexität, Wiederverwendung, externe Annahmen, Daten und Zustand, Security und Vertrauensgrenzen, Betrieb und Fehlerfälle, Tests, Anforderungen und Scope, Dokumentation sowie Projektregeln und Accessibility. UI/UX, Performance, fachliche Korrektheit und Patterns werden passenden Linsen zugeordnet. Jede Linse nennt Geprüftes, belegte und offene Findings sowie nicht geprüfte Bereiche.

Jede Linse prüft ein **Experte**. Er bringt das Fachwissen mit, der Review-Skill beschreibt die Aufgabe, die Linse den Schwerpunkt. Es gibt Experten für Security, Test, Fachlichkeit (Verhalten, Anforderungen), Architektur (Design, Wiederverwendung, Aufrufer, Annahmen, Daten), Betrieb, UX (Projektregeln, Accessibility) und Spezifikation (Dokumentation). Ein Experte mit mehreren Linsen prüft jede einzeln.

**Formale Invarianten.** Story-Lifecycle und Rollenrechte, Run-Invalidierung, Test-first und PR-/Merge-Gates werden formal modelliert. Bei betroffenen Änderungen ist die formale Prüfung ein Pflicht-Check; PDD Kit ist bevorzugt, aber nicht zwingend.

**Integration.** Der finale PR entsteht erst nach den Agenten-Reviews; mindestens eine menschliche Freigabe und erforderliche grüne Checks sind Pflicht. [[CON-002-geschutzte-integration]].

Die Beschreibung folgt der Vorlage unter `.github/PULL_REQUEST_TEMPLATE/`, je eine für Features, Bugs und Chores. Bei Features nennt sie Beschreibung, Schritte zum Nachvollziehen mit den Kriterien im Wortlaut, Screenshots mit Erklärung, kritischste Änderung, technisch noch zu Prüfendes, Annahmen des Agenten und Anpassungen an der Spezifikation. Trifft ein Abschnitt nicht zu, sagt er das. Geänderte und entfernte bestehende Qualitätsszenarien ermittelt die Factory selbst und stellt sie mit vorher und nachher voran.

Der PR nennt außerdem betroffene Tickets und Anforderungen, Abweichungen bzw. fehlgeschlagene Akzeptanztests, Blast Radius, Risk Score und eine knappe Zusammenfassung der Reviews, Tests und offenen nicht blockierenden Findings. Der Risk Score ersetzt weder menschliche Entscheidung noch Security-Gate.

**Pipelines.** Vorgesehen sind PR-Merge-Prüfung, nächtliche Regression, Release-Candidate-Prüfung für Tags, versionierte Releases und Deployment. Deployment und Installationsanleitung sollen dieselben Schritte verwenden; der technische Nachweis dafür ist offen. Semantic Versioning, Dependabot oder Alternative sowie Dependency-Track für `main`, Release Candidates und Releases sind vorgesehen; konkrete Datenflüsse und Aufbewahrung sind offen. Welches Dependency-Track die Pipeline nutzt, ist konfigurierbar. Ist keines konfiguriert, wird der Job dafür übersprungen und lässt den Lauf nicht scheitern. Schwachstellen prüft die Pipeline nicht mit Werkzeugen einer einzelnen Programmiersprache wie `npm audit`, denn die Factory ist unabhängig von der Programmiersprache.

**Nächtliche Regression.** Sie prüft `main` jede Nacht, auch ohne Änderung: alle Tests auf allen Plattformen der CI, die Browser-Tests und den Stand von Node und npm. Tests gegen ein echtes Modell gehören nicht dazu, sie kosten Kontingent. Schlägt sie fehl, entsteht ein Ticket in der Inbox ([[DR-007-inbox-als-tickets-ohne-status]]), solange keines offen ist.
