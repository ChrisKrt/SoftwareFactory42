---
id: DT-025
type: domain-term
title: Task
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CON-004-commits-auf-main]]"]
tags: [domain-term]
aliases: []
translations: {}
bounded-context:
agreed: false
stereotype:
---

# Task

**Definition.** Ein Todo, das der Implementierungsagent oder einer seiner Subagenten für eine User Story, einen Bug oder ein Chore ausführt.

Jede Task ist ein eigenes GitHub-Issue vom Typ `Task` und Sub-Issue ihres Tickets. Die Factory legt es erst vor dem finalen PR an, damit abgebrochene Runs keine Issues hinterlassen, und verlinkt es im PR. Der Merge schließt es zusammen mit dem Ticket. Eine Task ist kein eigenes Arbeitspaket und erscheint nicht im Backlog des Dashboards.
