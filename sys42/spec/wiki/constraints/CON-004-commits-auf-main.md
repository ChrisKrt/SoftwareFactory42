---
id: CON-004
type: constraint
title: Commits auf main
status: draft
created: 2027-01-01
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[CON-002-geschutzte-integration]]", "[[CON-003-deutsche-projektsprache]]", "[[DT-025-task]]"]
tags: [constraint]
category: technical
---

# Commits auf main

**Randbedingung.** Auf `main` landet je User Story, Bug oder Chore genau ein Commit in einer dieser Formen:

- `feat(#<User Story>): <Titel der User Story>`
- `fix(#<Bug>): <Titel des Bugs>`
- `chore(#<Chore>): <Titel des Chores>`

Darunter stehen eine Beschreibung und je [[DT-025-task]] eine Zeile `task(#<Task>): <Titel der Task>`. Titel stimmen mit den Issues überein; Präfixe der Formulare wie `[Story]` entfallen.

**Ausnahme für Aktualisierungen.** Commits von Dependabot haben keine Task und verlinken kein Ticket mit `Closes`. Ihre erste Zeile beginnt mit `chore(#192)`: Auf das dauerhafte Ticket [#192](https://github.com/ChrisKrt/SoftwareFactory42/issues/192) (Label `dauerhaft`) werden sie gebucht, es bleibt offen. Die Beschreibung des PR nennt zusätzlich [[QR-003-aktuelle-abhaengigkeiten]]. Die Ausnahme gilt nur, wenn alles zutrifft:

- Pull Request und Commit stammen vom Konto `dependabot[bot]`.
- GitHub bestätigt die Signatur des Commits. Den Autor allein kann jeder frei eintragen.
- Geändert sind nur `package.json`, `package-lock.json` oder die Version hinter `uses:` in Workflows.

Gemergt wird wie jeder Pull Request von Hand ([[CON-002-geschutzte-integration]]), und die Lizenzprüfung gilt auch hier ([[CON-005-nur-permissive-lizenzen]]).

**Sprache.** Beschreibung und Tasks folgen der Sprache der Oberfläche, Deutsch oder Englisch. Tickets, die im Refinement entstehen, ebenso. Bestehende Tickets werden nicht übersetzt.

**Herkunft.** [[SRC-001-software-factory-konzept]], präzisiert von Christian am 2027-01-01.

**Auswirkung.** Ein Feature mit mehreren Stories ergibt einen PR mit einem Commit je Story ([[RS-001-feature-vom-start-bis-zum-merge]]). Geprüft ist der Stand nach dem letzten Commit. Der CI-Check `commits` vergleicht jeden Commit eines PR mit seinen Issues. Er prüft die Form, nicht die Sprache. Die Beschreibung des PR verlinkt jedes Ticket und jede Task der Commits mit `Closes #<Nummer>`, sonst schlägt der Check fehl. Auch die Ausnahme für Aktualisierungen prüft er. Commits vor dieser Regel bleiben unverändert.
