---
id: DIA-001
type: diagram
title: Story Lebenszyklus
status: draft
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [diagram]
diagram-type: activity
syntax: mermaid
shows: ["[[CC-001-ticketlebenszyklus]]", "[[DT-007-user-story]]"]
---

# Story Lebenszyklus

Die belegten Statusübergänge und der separate Obsolete-Fall; weitere zulässige Übergänge sind noch nicht festgelegt.

```mermaid
stateDiagram-v2
    state "Inbox (ohne Status)" as Inbox
    state "In Review" as InReview
    [*] --> Inbox: Frage, Idee oder Meldung
    Inbox --> Backlog: Typ wählen und übernehmen
    Inbox --> [*]: mit Begründung ablehnen
    Backlog --> Ready: Refinement abgeschlossen
    Ready --> Doing: Feature starten
    Doing --> Ready: Arbeit zurückstellen
    Doing --> InReview: PR geöffnet
    InReview --> Done: PR gemergt
    Done --> [*]
    Doing --> Obsolete: schließen und kennzeichnen
    Ready --> Obsolete: schließen und kennzeichnen
```

Die Inhaltssperre bleibt beim Zurücksetzen auf `Ready` bestehen. `Obsolete` ist eine separate Kennzeichnung, kein Project-Status.

**Bezug.** [[CC-001-ticketlebenszyklus]].
