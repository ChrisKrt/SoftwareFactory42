# Projektregeln

Ergänzt `sys42/method/AGENTS.md` und geht bei Widerspruch vor.

## Backlog

Nach [[DR-002-aufteilung-zwischen-spezifikation-und-github]]:

- „Spezifikation“ heißt der Inhalt, „systems42“ nur der Standard, nach dem sie aufgebaut ist ([[DT-003-spezifikation]]).
- Im Wiki stehen funktionale Anforderungen nur bis zur Feature-Ebene. User Stories, Bugs und Chores werden nicht als Wiki-Seiten angelegt.
- Priorität und Release eines Features werden nur im Wiki geändert; Status, Sprint, Zuweisung und Arbeitsreihenfolge nur im GitHub Project.
- Offene Fragen und Notizen sind Tickets ohne Status in der Inbox ([[DR-007-inbox-als-tickets-ohne-status]]). Neue `ISS-*`-Seiten werden nicht angelegt, `sys42/spec/inbox/` bleibt leer. Übrig ist nur die beantwortete [[ISS-003-github-konfiguration]].

## Änderungen auf `main`

Nach [[CON-002-geschutzte-integration]] gibt es keine direkten Pushes auf `main`, auch nicht für `draft`- und `review`-Seiten. Jede Änderung geht per Pull Request.

## Spezifikation im selben Pull Request

Nach [[DR-006-spezifikation-im-selben-pull-request]] ändern Features, Bugs und Chores die betroffenen Wiki-Seiten direkt in ihrem PR, ohne Capture:

- Reihenfolge: erst das Kriterium, dann der Test, dann der Code.
- Akzeptanzkriterien stehen nur in User Stories auf GitHub, nie auf Feature-Seiten (`FR-*`). Fehlt eines, entscheidet die Person, und es wird in der Story nachgetragen.
- Qualitätsanforderungen (`QR-*`) haben messbare Qualitätsszenarien. Jedes beginnt mit der Zeile `**Scenario (Q42 quality scenario).** Titel`, darunter je ein Punkt für Source, Stimulus, Environment, Response und Measure.
- Ein bestehendes Szenario ändert sich nur auf Verlangen von Ticket oder Person. Der PR zeigt es mit vorher und nachher.
- Agenten ändern `status` nicht. Neue Seiten beginnen als `draft`.
- Agenten ändern nur `sys42/spec/wiki/` und `sys42/spec/index.md`. Ergebnisse aus Diskussionen und Hinweise auf fremde Quellen werden Tickets in der Inbox.

## Bugs zuordnen

Nach [[CC-002-test-first-und-reviews]]. Der Skill `bug-zuordnen` unter `.github/skills/` beschreibt das Vorgehen.

- Jeder Bug nennt die verletzte User Story, die verletzte Qualitätsanforderung oder beides. Ein Verweis nur auf ein Feature genügt nicht.
- Schlug kein bestehendes Kriterium fehl, kommt ein neues hinzu: ein Akzeptanzkriterium an der User Story oder ein Qualitätsszenario auf der Seite `QR-*`.
- Passt nichts, rät der Agent nicht, sondern schlägt der Person eine neue User Story oder Qualitätsanforderung vor.

## Umsetzung

Features werden nach dem Ablauf in [[RS-001-feature-vom-start-bis-zum-merge]] umgesetzt, nicht mit `sys42-implement` (ein Feature mit allen Stories statt eine Anforderung je Lauf).
