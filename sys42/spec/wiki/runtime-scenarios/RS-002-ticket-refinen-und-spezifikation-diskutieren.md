---
id: RS-002
type: runtime-scenario
title: Ticket refinen und Spezifikation diskutieren
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CC-001-ticketlebenszyklus]]", "[[CC-003-agentensicherheit-und-nachvollziehbarkeit]]"]
tags: [runtime-scenario]
steps:
  - from: "[[STK-001-verantwortliche-entwickelnde-person]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Refinement oder Diskussion starten
  - from: "[[BB-001-factory-dashboard]]"
    to: "[[BB-003-lokale-agentenruntime]]"
    message: Kontext und Verlauf übergeben
  - from: "[[BB-003-lokale-agentenruntime]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Antwort, Fragen und Vorschläge liefern
  - from: "[[BB-001-factory-dashboard]]"
    to: "[[EIF-001-github]]"
    message: Geprüfte Ticketänderung oder neues Ticket schreiben
realizes: ["[[FR-001-backlog-verwalten]]", "[[FR-002-spezifikation-nutzen]]"]
decisions: ["[[DR-005-chat-ag-ui-und-a2ui]]"]
state: current
superseded-by:
---

# Ticket refinen und Spezifikation diskutieren

> follows [[arc42]] (section 6)

## Notes

**Refinement.** Der Auftrag gilt für ein Ticket, bei einem Feature auch für seine Stories. Die KI schlägt Inhalte vor und stellt Fragen mit Empfehlung. Das Dashboard prüft jeden Vorschlag gegen den aktuellen Stand in GitHub und schreibt ihn ohne Einzelbestätigung. Abgelehnt wird, was nicht zum Auftrag gehört, ab `Doing` oder gesperrt ist oder inzwischen von jemand anderem geändert wurde. Den Status ändert nur die Person. Solange das Refinement läuft, startet das Feature nicht.

**Kontext.** Jede Nachricht nennt die geöffnete Seite, das geöffnete Ticket oder den geöffneten Pull Request, markierte Zeilen und angehängte Verweise. Das Dashboard liest deren Inhalt selbst im aktuellen Stand. Ein geöffneter Pull Request geht in dem Stand mit, den die Seite zeigt. Einen Pull Request bekommt die KI als Beschreibung, Kommentare und Diff; die Dateien, die sie liest, zeigen den Stand ohne ihn.

**Diskussion.** Die KI belegt Aussagen mit Seiten der Spezifikation. Das Ergebnis entwirft sie als Notiz; die Person prüft sie und legt sie als Ticket in die Inbox ([[DR-007-inbox-als-tickets-ohne-status]]). Seiten ändern sich erst, wenn sie daraus ein Feature, eine User Story, einen Bug oder ein Chore macht und dessen PR gemergt ist ([[DR-006-spezifikation-im-selben-pull-request]]). Braucht die KI eine Entscheidung, darf sie ein Formular zeigen. Ein Klick darin wird zu einer Nachricht der Person und löst sonst nichts aus.

**Rechte.** Die KI liest nur eine saubere Kopie des aktuellen Commits und hat keinen Zugriff auf GitHub. Sie kann einen Pull Request weder freigeben noch mergen. Gespräche speichert das Dashboard nur auf dem Rechner der Person; sie gehen nach einem Neustart weiter.
