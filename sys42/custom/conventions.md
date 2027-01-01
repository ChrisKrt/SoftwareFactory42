# Projektregeln

Ergänzt `sys42/method/AGENTS.md` und geht bei Widerspruch vor.

## Backlog

Nach [[DR-002-aufteilung-zwischen-systems42-und-github]]:

- Im Wiki stehen funktionale Anforderungen nur bis zur Feature-Ebene. User Stories, Bugs und Chores werden nicht als Wiki-Seiten angelegt.
- Priorität und Release eines Features werden nur im Wiki geändert; Status, Sprint, Zuweisung und Arbeitsreihenfolge nur im GitHub Project.
- `ISS-*` sind Fragen zur Spezifikation, keine Arbeitstickets.

## Änderungen auf `main`

Nach [[CON-002-geschutzte-integration]] gibt es keine direkten Pushes auf `main`, auch nicht für `draft`- und `review`-Seiten. Jede Änderung geht per Pull Request.

## Umsetzung

Features werden nach dem Ablauf in [[RS-001-feature-vom-start-bis-zum-merge]] umgesetzt, nicht mit `sys42-implement` (ein Feature mit allen Stories statt eine Anforderung je Lauf).
