# Factory Dashboard

Lokale Oberfläche für Backlog, Spezifikation und Feature-Läufe ([BB-001](../../sys42/spec/wiki/building-blocks/BB-001-factory-dashboard.md)). Der Ablauf selbst steht in [`packages/workflow`](../../packages/workflow/src/feature-run.ts), die KI-Anbindung in [`packages/agent-runtime`](../../packages/agent-runtime/README.md).

## Demo ohne GitHub und KI

```
npm ci
npm run demo
```

Öffne <http://localhost:4243>, dann im Backlog das Feature #1 und „Feature lokal starten“. GitHub und Agenten sind ersetzt. Git, Commits und Testläufe sind echt und liegen in einem Temp-Ordner.

## Echter Betrieb

1. Node ab 22.18, `git` und `gh` installieren. Mit dem GitHub-Konto anmelden, das Copilot hat: `gh auth login`. Dann das Recht auf Projects ergänzen: `gh auth refresh -s project`.
2. In [`factory.config.json`](../../factory.config.json) steht das GitHub Project der Factory, hier [Nummer 11](https://github.com/users/ChrisKrt/projects/11). Ein anderes Project braucht ein Auswahlfeld `Status` mit `Backlog`, `Ready`, `Doing`, `In Review`, `Done` und für Sprints ein Iterationsfeld `Sprint`.
3. Die KI läuft über GitHub Copilot mit der Anmeldung aus Schritt 1, ein Schlüssel für die Claude API ist nicht nötig. Das Modell steht unter `agent.model`. `claude-sonnet-5.6` gibt es [laut GitHub](https://blog.github.com/changelog/2026-12-21-claude-opus-5-6-and-claude-sonnet-5-6-in-github-copilot/) ab Copilot Pro, `claude-opus-5.6` ab Pro+. Passt Konto oder Modell nicht, nennt das Dashboard die verfügbaren Modelle und startet keinen Run.
4. Bei Bedarf Umgebungsvariablen setzen:

| Variable | Zweck |
| --- | --- |
| `COPILOT_GITHUB_TOKEN` | Ersetzt die Anmeldung von `gh` für die KI: ein fein abgestuftes Token mit dem Recht „Copilot Requests“, das sonst nichts darf |
| `ANTHROPIC_API_KEY` | Nur für die Claude API, mit `"runtime": "copilot-anthropic"` (Copilot SDK) oder `"claude"` (Claude Agent SDK). Modelle heißen dort `claude-sonnet-5-6` statt `claude-sonnet-5.6`. |
| `FACTORY_APP_ID`, `FACTORY_APP_KEY_FILE` | GitHub App, die Branch und Pull Request einreicht. Ohne sie ist die angemeldete Person Autor und kann den PR nicht selbst freigeben. |
| `PORT` | Standard ist 4242 |

5. `npm start` und <http://localhost:4242> öffnen.

Ein Run startet nur mit sauberem, aktuellem `main`. Worktrees liegen unter `~/.software-factory/worktrees` und bleiben nach einem Run erhalten.

## Refinement und Diskussion

- **Refinement** startest du im Ticket mit „Mit KI refinen …“. Die KI fragt nach, was fehlt, und ändert das Ticket. An einem Feature umfasst der Auftrag auch seine Stories. Neue Stories und Chores entstehen nur unter diesem Feature. Den Status änderst nur du.
- **Diskussion** startest du auf einer Seite der Spezifikation. Das Ergebnis entwirft die KI als Notiz, du prüfst sie und reichst sie als Pull Request für `sys42/spec/inbox/` ein.

Die KI liest in beiden Fällen nur eine saubere Kopie des aktuellen Commits und hat keinen Zugriff auf GitHub. Ihre Vorschläge prüft und schreibt das Dashboard: nur Tickets des Auftrags, nur vor `Doing`, nie über eine zwischenzeitliche Änderung hinweg.

## Plan und Planreview überspringen

Beim Start eines Features wählst du unter „Planung“, ob der Run mit Plan und Planreview, nur mit Plan oder ganz ohne Planung läuft. Die Voreinstellung steht als `planning` in `factory.config.json`: `mit-review`, `ohne-review` oder `ohne`. Ohne Plan leitet der Implementierungsagent das Vorgehen selbst ab und stellt fachliche Fragen, bevor er die Tests schreibt. Test first Gate, alle zwölf Reviews, Sandbox und deine Freigabe bleiben in jedem Fall.

## Festlegungen, die die Spezifikation offen lässt

- Schlägt beim Start ein Statuswechsel fehl, nimmt das Dashboard die vorherigen zurück und verwirft den Worktree.
- Die Inhaltssperre steht als Label `inhalt-gesperrt` am Issue, damit sie ein Zurücksetzen auf `Ready` überlebt.
- Nach dem Öffnen des PR setzt das Dashboard Feature und Stories auf `In Review`, mit der Anmeldung der Person.
- Vor dem Push ersetzt das Dashboard die Arbeitscommits durch einen Commit je Story (`feat(#…)`, siehe CON-004). Eine Datei, die mehrere Stories ändern, erreicht ihren Endstand mit der letzten davon. Dort landen auch Korrekturen aus dem Review. Geprüft ist nur der Stand nach dem letzten Commit.
- Tasks werden erst kurz vor dem PR als Sub-Issues angelegt und mit „Erledigte Tickets schließen“ geschlossen. Ein Fehler danach lässt sie offen unter ihrer Story stehen.
- Eine eingereichte Notiz bekommt ein eigenes Chore samt Task, damit auch ihr Commit ein Ticket hat.
- Die Sprache der Oberfläche liegt in `~/.software-factory/settings.json`. Ihr folgen Commits, Refinement und Diskussion. Notizen für die Spezifikation bleiben deutsch.
- Bei einer nicht autorisierten Änderung arbeitet der Run mit dem Story-Stand vom Start weiter und zeigt eine Warnung.
- Während eines Refinements startet das zugehörige Feature nicht, und je Feature gibt es nur ein Refinement zur selben Zeit.

## Noch nicht enthalten

- Skills und MCP-Server aus dem Repository, siehe Agentenruntime.
- Eigenständige Läufe für Bugs und Chores, Delegation an die Cloud.
- Die formale Prüfung der Gates. Sie stehen dafür als reine Funktionen in [`gates.ts`](../../packages/workflow/src/gates.ts).
- Runs und Gespräche überleben keinen Neustart des Dashboards. Branch, Worktree und PR bleiben erhalten, ebenso geänderte Tickets und eingereichte Notizen.

## Tests

`npm test` prüft Ablauf und Server, `npm run test:e2e` Feature-Lauf, Refinement und Diskussion im Browser samt WCAG-Regeln. Der Testbefehl in `factory.config.json` läuft in der Sandbox. Dort gibt es kein Netz und `npx` nicht überall, deshalb ruft er Vitest direkt über `node` auf.
