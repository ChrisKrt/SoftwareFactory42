# Factory Dashboard

Lokale Oberfläche für Backlog, Spezifikation und Feature-Läufe ([BB-001](../../sys42/spec/wiki/building-blocks/BB-001-factory-dashboard.md)). Der Ablauf selbst steht in [`packages/workflow`](../../packages/workflow/src/feature-run.ts), die KI-Anbindung in [`packages/agent-runtime`](../../packages/agent-runtime/README.md).

## Demo ohne GitHub und KI

```
npm ci
npm run demo
```

Öffne <http://localhost:4243>, dann im Backlog das Feature #1 und „Feature lokal starten“. GitHub und Agenten sind ersetzt. Git, Commits und Testläufe sind echt und liegen in einem Temp-Ordner.

## Echter Betrieb

1. Node ab 22.18, `git` und `gh` installieren. Die Anmeldung braucht das Recht auf Projects: `gh auth refresh -s project`.
2. In [`factory.config.json`](../../factory.config.json) die Nummer des GitHub Projects eintragen. Es braucht ein Auswahlfeld `Status` mit `Backlog`, `Ready`, `Doing`, `In Review`, `Done` und für Sprints ein Iterationsfeld `Sprint`.
3. Zugangsdaten als Umgebungsvariablen setzen:

| Variable | Zweck |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude, über das Copilot SDK oder das Claude Agent SDK |
| `COPILOT_GITHUB_TOKEN` | Ersatzweise Modelle aus dem Copilot-Abo, nur mit `"runtime": "copilot"` |
| `FACTORY_APP_ID`, `FACTORY_APP_KEY_FILE` | GitHub App, die Branch und Pull Request einreicht. Ohne sie ist die angemeldete Person Autor und kann den PR nicht selbst freigeben. |
| `PORT` | Standard ist 4242 |

4. `npm start` und <http://localhost:4242> öffnen.

Ein Run startet nur mit sauberem, aktuellem `main`. Worktrees liegen unter `~/.software-factory/worktrees` und bleiben nach einem Run erhalten.

## Festlegungen, die die Spezifikation offen lässt

- Schlägt beim Start ein Statuswechsel fehl, nimmt das Dashboard die vorherigen zurück und verwirft den Worktree.
- Die Inhaltssperre steht als Label `inhalt-gesperrt` am Issue, damit sie ein Zurücksetzen auf `Ready` überlebt.
- Nach dem Öffnen des PR setzt das Dashboard Feature und Stories auf `In Review`, mit der Anmeldung der Person.
- Arbeits- und Fixup-Commits werden vor dem Push zu einem `feat(#…)`-Commit zusammengefasst, weil der Merge per Rebase erfolgt.
- Bei einer nicht autorisierten Änderung arbeitet der Run mit dem Story-Stand vom Start weiter und zeigt eine Warnung.

## Noch nicht enthalten

- Refinement und Diskussion der Spezifikation mit KI. Die Runtime hat dafür noch keine Phase.
- Skills und MCP-Server aus dem Repository, siehe Agentenruntime.
- Eigenständige Läufe für Bugs und Chores, Delegation an die Cloud.
- Die formale Prüfung der Gates. Sie stehen dafür als reine Funktionen in [`gates.ts`](../../packages/workflow/src/gates.ts).
- Runs überleben keinen Neustart des Dashboards. Branch, Worktree und PR bleiben erhalten.

## Tests

`npm test` prüft Ablauf und Server, `npm run test:e2e` den Feature-Lauf im Browser samt WCAG-Regeln. Der Testbefehl in `factory.config.json` läuft in der Sandbox. Dort gibt es kein Netz und `npx` nicht überall, deshalb ruft er Vitest direkt über `node` auf.
