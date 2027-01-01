---
id: RS-001
type: runtime-scenario
title: Feature vom Start bis zum Merge
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [runtime-scenario]
steps:
  - from: "[[STK-001-verantwortliche-entwickelnde-person]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Feature auswählen und starten
  - from: "[[BB-001-factory-dashboard]]"
    to: "[[BB-003-lokale-agentenruntime]]"
    message: Geprüften Kontext und Auftrag übergeben
  - from: "[[BB-003-lokale-agentenruntime]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Phasen und Ergebnis anzeigen
  - from: "[[STK-001-verantwortliche-entwickelnde-person]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Ergebnis prüfen und manuell integrieren
realizes: ["[[FR-003-feature-delegieren]]", "[[FR-004-runs-und-ergebnisse-verfolgen]]"]
decisions: []
state: target
superseded-by:
---

# Feature vom Start bis zum Merge

> follows [[arc42]] (section 6)

## Notes

1. Person aktualisiert `main`, wählt Feature und startet den Run; das Dashboard prüft den Checkout und setzt startbereite Arbeit auf `Doing`.
2. Planungsagent plant; unabhängiger Planreview prüft. Ungeklärte fachliche Entscheidungen gehen an die verantwortliche Person. Die Person kann beim Start nur das Planreview oder die ganze Planung überspringen. Ohne Plan stellt der Implementierungsagent diese Fragen, bevor er Tests schreibt; Schritte 3 bis 6 gelten unverändert.
3. Implementierungsagent ergänzt fehlende Qualitätsszenarien, Invarianten und Begriffe in sys42 ([[DR-006-spezifikation-im-selben-pull-request]]). Fehlende Akzeptanzkriterien einer Story legt er der Person vor. Danach erstellt und startet er ausführbare Tests für alle Akzeptanzkriterien vor Produktcode, mit eigenen Testdateien je Story. Danach setzt er die Stories nacheinander auf einem Feature-Branch um und meldet je Story Beschreibung und Tasks.
4. Elf read-only Reviews laufen parallel, Security zuletzt. Nur der Implementierungsagent behebt Findings; danach beginnt eine vollständige neue Runde.
5. Bei fehlendem Fortschritt oder Tool-Fehler stoppt die Automation und übergibt Befunde. Ein Security-Blocker verhindert den finalen PR.
6. Nach erfolgreicher Review-Schleife legt die Factory die Tasks als Issues an, und der Agent erstellt den PR mit einem Commit je Story ([[CON-004-commits-auf-main]]) und einer Beschreibung nach der Vorlage des Repositories. Screenshots nimmt die Factory in der Sandbox auf. Die Person prüft, gibt frei und führt den manuellen Rebase-and-merge aus, im Dashboard oder in GitHub; der Merge schließt die verlinkten Stories und Tasks. Das Feature schließt die Factory, sobald keine seiner Stories mehr offen ist.

Dargestellt ist der lokale Weg. Beim späteren Cloud-Weg übernimmt [[BB-002-github-gehostete-agentenruntime]] dieselben Schritte.

Der Ablauf ist Zielbild, kein Machbarkeitsnachweis: [Ticket #79](https://github.com/ChrisKrt/SoftwareFactory42/issues/79), [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76).
