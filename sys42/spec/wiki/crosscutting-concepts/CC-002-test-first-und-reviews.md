---
id: CC-002
type: crosscutting-concept
title: Test first und Reviews
status: draft
created: 2026-12-31
updated: 2027-01-01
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

**Kriterium vor Test vor Code.** Fehlt den verknüpften Seiten ein Gherkin-Kriterium, eine Business-Invariante oder ein Begriff, ergänzt der Implementierungsagent sie zuerst, schreibt dann den Test und danach den Code. Alles liegt im selben PR. Ein bestehendes Kriterium ändert er nur, wenn Ticket oder Person es verlangen. Ein Bug braucht ein neues Kriterium, außer ein bestehendes schlug fehl.

**Review.** Pro codeverändernder Feature-, Bug- oder Chore-Änderung laufen je Runde zwölf read-only Review-Agenten gegen denselben Branch-Stand: elf parallel, Security/Trust zuletzt. Findings werden zugeordnet, nur der Implementierungsagent behebt sie; anschließend beginnt eine vollständige neue Runde. Es gibt keine feste Rundengrenze. Bei Stagnation oder Tool-Fehler erfolgt ein Handoff. Security-Blocker verhindern den finalen PR. Reine Dokumentations- und Metadatenänderungen erhalten passende Prüfungen.

Die Linsen sind Verhalten und Schnittstellen, betroffene Aufrufer, Design und Komplexität, Wiederverwendung, externe Annahmen, Daten und Zustand, Security und Vertrauensgrenzen, Betrieb und Fehlerfälle, Tests, Anforderungen und Scope, Dokumentation sowie Projektregeln und Accessibility. UI/UX, Performance, fachliche Korrektheit und Patterns werden passenden Linsen zugeordnet. Jede Linse nennt Geprüftes, belegte und offene Findings sowie nicht geprüfte Bereiche.

**Formale Invarianten.** Story-Lifecycle und Rollenrechte, Run-Invalidierung, Test-first und PR-/Merge-Gates werden formal modelliert. Bei betroffenen Änderungen ist die formale Prüfung ein Pflicht-Check; PDD Kit ist bevorzugt, aber nicht zwingend.

**Integration.** Der finale PR entsteht erst nach den Agenten-Reviews; mindestens eine menschliche Freigabe und erforderliche grüne Checks sind Pflicht. [[CON-002-geschutzte-integration]].

Die Beschreibung folgt der Vorlage unter `.github/PULL_REQUEST_TEMPLATE/`, je eine für Features, Bugs und Chores. Bei Features nennt sie Beschreibung, Schritte zum Nachvollziehen mit den Kriterien im Wortlaut, Screenshots mit Erklärung, kritischste Änderung, technisch noch zu Prüfendes, Annahmen des Agenten und Anpassungen an der Spezifikation. Trifft ein Abschnitt nicht zu, sagt er das. Geänderte und entfernte bestehende Kriterien ermittelt die Factory selbst und stellt sie mit vorher und nachher voran.

Der PR nennt außerdem betroffene Tickets und Anforderungen, Abweichungen bzw. fehlgeschlagene Akzeptanztests, Blast Radius, Risk Score und eine knappe Zusammenfassung der Reviews, Tests und offenen nicht blockierenden Findings. Der Risk Score ersetzt weder menschliche Entscheidung noch Security-Gate.

**Pipelines.** Vorgesehen sind PR-Merge-Prüfung, nächtliche Regression, Release-Candidate-Prüfung für Tags, versionierte Releases und Deployment. Deployment und Installationsanleitung sollen dieselben Schritte verwenden; der technische Nachweis dafür ist offen. Semantic Versioning, Dependabot oder Alternative sowie Dependency-Track für `main`, Release Candidates und Releases sind vorgesehen; konkrete Datenflüsse und Aufbewahrung sind offen.
