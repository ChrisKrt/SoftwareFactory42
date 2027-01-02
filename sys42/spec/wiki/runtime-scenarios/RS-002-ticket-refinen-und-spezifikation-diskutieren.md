---
id: RS-002
type: runtime-scenario
title: Ticket refinen und Spezifikation diskutieren
status: draft
created: 2027-01-01
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CC-001-ticketlebenszyklus]]", "[[CC-003-agentensicherheit-und-nachvollziehbarkeit]]"]
tags: [runtime-scenario]
steps:
  - from: "[[STK-001-verantwortliche-entwickelnde-person]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Nachricht oder Auftrag in der geöffneten Ansicht
  - from: "[[BB-001-factory-dashboard]]"
    to: "[[BB-003-lokale-agentenruntime]]"
    message: Agent, Kontext und Verlauf übergeben
  - from: "[[BB-003-lokale-agentenruntime]]"
    to: "[[BB-001-factory-dashboard]]"
    message: Antwort, Fragen und Vorschläge liefern
  - from: "[[BB-001-factory-dashboard]]"
    to: "[[EIF-001-github]]"
    message: Übernommenen Vorschlag prüfen und schreiben
realizes: ["[[FR-001-backlog-verwalten]]", "[[FR-002-spezifikation-nutzen]]"]
decisions: ["[[DR-005-chat-ag-ui-und-a2ui]]"]
state: current
superseded-by:
---

# Ticket refinen und Spezifikation diskutieren

> follows [[arc42]] (section 6)

## Notes

**Agenten.** Jede Ansicht hat einen voreingestellten Agenten: Inbox, Refinement, Spezifikation, Review oder Allgemein. Ist im Ticket ein Abschnitt zu Abuse Stories oder Threat Model markiert, antwortet der Security-Experte. Den Agenten bestimmt das Dashboard aus Ansicht und Ticketstand, nie aus dem Inhalt eines Tickets. Die Person kann einen anderen wählen, der zur Ansicht passt. Jede Antwort nennt ihren Agenten.

**Gespräche.** Jede Ansicht hat eigene Gespräche. Beim Wechsel der Seite bleiben sie und die nicht abgeschickte Eingabe erhalten. Das Dashboard speichert sie nur auf dem Rechner der Person; sie gehen nach einem Neustart weiter.

**Kontext.** Jede Nachricht nennt die geöffnete Seite, das geöffnete Ticket oder den geöffneten Pull Request, markierte Zeilen oder Abschnitte und angehängte Verweise. Das Dashboard liest deren Inhalt selbst im aktuellen Stand. Der Inbox-Agent bekommt dazu die Tickets der Inbox. Was wegen des Umfangs fehlt, nennt der Chat. Ein geöffneter Pull Request geht in dem Stand mit, den die Seite zeigt. Die Dateien, die die KI liest, zeigen den Stand ohne ihn. Weitere Tickets und Pull Requests des Repositories schlägt sie bei Bedarf nach.

**Vorschläge.** Die KI schreibt nie selbst. Sie schlägt Änderungen, neue Stories und Chores, Einordnungen oder Ticketentwürfe vor, jeder Agent nur, was zu seiner Aufgabe gehört. Die Person übernimmt oder verwirft sie einzeln oder gemeinsam, erst dann schreibt das Dashboard nach GitHub. Dabei prüft es jeden Vorschlag erneut gegen den aktuellen Stand. Abgelehnt wird, was nicht zum Auftrag gehört, ab `Doing` oder gesperrt ist oder inzwischen geändert wurde.

**Refinement.** Der Auftrag gilt für ein Ticket, bei einem Feature auch für seine Stories. Den Status ändert nur die Person. Abuse Stories und Threat Model schreibt ausschließlich der Security-Experte; der Refinement-Agent zieht ihn selbst hinzu. Fällt er aus, bleiben die Abschnitte, wie sie sind, und der Chat sagt es. Solange der Refinement-Agent antwortet oder das Dashboard schreibt, startet das Feature nicht. Ein ruhendes Gespräch sperrt nichts.

**Inbox.** Der Inbox-Agent ordnet Tickets als Feature, User Story, Bug, Chore, offene Frage oder Duplikat ein und begründet es. Ändert sich ein Ticket danach, gilt der Vorschlag als veraltet und lässt sich nicht mehr übernehmen.

**Diskussion.** Die KI belegt Aussagen mit Seiten der Spezifikation. Das Ergebnis entwirft sie auf Wunsch als Ticket; die Person passt den Entwurf an und legt ihn in die Inbox ([[DR-007-inbox-als-tickets-ohne-status]]). Das Ticket nennt den Agenten und die Person, die es geprüft hat. Seiten ändern sich erst, wenn sie daraus ein Feature, eine User Story, einen Bug oder ein Chore macht und dessen PR gemergt ist ([[DR-006-spezifikation-im-selben-pull-request]]). Braucht die KI eine Entscheidung, darf sie ein Formular zeigen. Ein Klick darin wird zu einer Nachricht der Person und löst sonst nichts aus.

**Rechte.** Die KI liest eine saubere Kopie des aktuellen Commits. Tickets und Pull Requests liest das Dashboard für sie, begrenzt auf das eigene Repository sowie Zahl und Umfang je Antwort. Ein Token bekommt sie nie. Sie kann weder schreiben noch einen Pull Request freigeben oder mergen.
