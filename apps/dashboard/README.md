# Factory Dashboard

Lokale Oberfläche für Backlog, Spezifikation und Feature-Läufe ([BB-001](../../sys42/spec/wiki/building-blocks/BB-001-factory-dashboard.md)). Der Ablauf selbst steht in [`packages/workflow`](../../packages/workflow/src/feature-run.ts), die KI-Anbindung in [`packages/agent-runtime`](../../packages/agent-runtime/README.md).

## Demo ohne GitHub und KI

```
npm ci
npm run demo
```

Öffne <http://localhost:4243>, dann im Backlog das Feature #1 und „Feature lokal starten“. GitHub und Agenten sind ersetzt. Git, Commits und Testläufe sind echt und liegen in einem Temp-Ordner.

## Echter Betrieb

1. Node ab 22.18 (die CI nutzt die Version aus `.node-version`), `git` und `gh` installieren. Mit dem GitHub-Konto anmelden, das Copilot hat: `gh auth login`. Dann das Recht auf Projects ergänzen: `gh auth refresh -s project`.
2. In [`factory/factory.config.json`](../../factory/factory.config.json) steht das GitHub Project der Factory, hier [Nummer 11](https://github.com/users/ChrisKrt/projects/11). Ein anderes Project braucht ein Auswahlfeld `Status` mit `Backlog`, `Ready`, `Doing`, `In Review`, `Done` und für Sprints ein Iterationsfeld `Sprint`. Der Workflow „Item closed“ des Projects muss eingeschaltet sein und auf `Done` setzen, „Pull request linked to issue“ auf `In Review`. Sonst fallen Tickets auf `Doing` zurück, sobald ein PR sie verlinkt. Neue Tickets dürfen dort nicht automatisch einen Status bekommen, sonst umgehen sie die [Inbox](#inbox).
3. Die KI läuft über GitHub Copilot mit der Anmeldung aus Schritt 1, ein Schlüssel ist nicht nötig. Voreingestellt ist Copilot Fusion (`agent.model`: `fusion`). Jede Person wählt ihr Modell im Dashboard, siehe [Modelle](#modelle).
4. Bei Bedarf Umgebungsvariablen setzen:

| Variable | Zweck |
| --- | --- |
| `COPILOT_GITHUB_TOKEN` | Ersetzt die Anmeldung von `gh` für die KI: ein fein abgestuftes Token mit dem Recht „Copilot Requests“, das sonst nichts darf |
| `ANTHROPIC_API_KEY` | Nur für die Claude API, mit `"runtime": "copilot-anthropic"`. Modelle heißen dort `claude-sonnet-5-6` statt `claude-sonnet-5.6`. |
| `FACTORY_APP_ID`, `FACTORY_APP_KEY_FILE` | GitHub App, die Branch und Pull Request einreicht. Ohne sie ist die angemeldete Person Autor und kann den PR nicht selbst freigeben. |
| `PORT` | Standard ist 4242 |

5. `npm start` und <http://localhost:4242> öffnen.

Ein Run startet nur mit sauberem, aktuellem `main`. Worktrees liegen unter `~/.software-factory/worktrees` und bleiben nach einem Run erhalten.

## Aufbau wie VS Code

Links stehen Inbox, Backlog, Kapitel der Spezifikation und Läufe, in der Mitte das geöffnete Dokument in Reitern, rechts der Chat. Ein Klick öffnet einen Reiter zur Vorschau, ein Doppelklick heftet ihn an. Oben rechts wechselst du zwischen Deutsch und Englisch sowie hellen und dunklen Farben.

| Taste | Wirkung |
| --- | --- |
| `Strg P` | Seite, Ticket, Pull Request oder Run nach Namen öffnen |
| `Strg B` | Seitenleiste ein- oder ausblenden |
| `Strg Alt B` | Chat ein- oder ausblenden |

Markdown zeigt Mermaid-Diagramme, Hinweisboxen, Tabellen, eingefärbten Code und Verweise zwischen den Seiten. Die Nummern am Rand sind die Zeilen der Datei.

## Inbox

Die Inbox zeigt offene Tickets ohne Status: Fragen, Ideen und Meldungen, über die noch niemand entschieden hat ([DR-007](../../sys42/spec/wiki/decisions/DR-007-inbox-als-tickets-ohne-status.md)). Im Ticket wählst du einen Typ und übernimmst es ins Backlog, oder du lehnst es ab. Die Begründung ist Pflicht und steht danach als Kommentar in GitHub. „Inbox vorsortieren“ gruppiert die Tickets nach den Vorschlägen des Inbox-Agenten.

## Chat

Welcher Agent antwortet, hängt von der offenen Ansicht ab. Unter dem Eingabefeld kannst du einen anderen wählen, der dort passt.

| Ansicht | Agent | Schlägt vor |
| --- | --- | --- |
| Inbox und ihre Tickets | Inbox-Agent | Typ, Duplikat, verletzte Story |
| Ticket im Backlog | Refinement-Agent | geänderte Tickets, neue Stories und Chores |
| Markierung in Abuse Story oder Threat Model | Security-Experte | diese Abschnitte |
| Seite der Spezifikation | Spezifikations-Agent | Ticketentwürfe |
| Pull Request | Review-Agent | Ticketentwürfe |
| alles andere | Allgemeiner Agent | Ticketentwürfe |

- **Ohne Prompt:** „Inbox vorsortieren“, „Einordnen lassen“ und „Ausarbeiten lassen“ geben dem Agenten direkt seinen Auftrag.
- **Vorschläge** stehen als Karte im Chat, bei Änderungen mit Unterschied. Nach GitHub schreibt das Dashboard erst, wenn du sie übernimmst, und nur, solange das Ticket unverändert ist.
- **Gespräche** gehören zu ihrer Ansicht. Wechselst du die Seite, bleiben Chat und nicht abgeschickte Eingabe dort stehen, auch nach einem Neuladen. Alle früheren findest du im Verlauf.
- **Kontext:** Die offene Seite, das offene Ticket oder der offene Pull Request gehört automatisch zur Nachricht, markierter Text ebenso. Der Knopf mit dem Auge schließt Seiten und Pull Requests aus. Mit `#` hängst du weitere an.
- **Nachschlagen:** Die KI liest die Dateien des aktuellen Commits und fragt bei Bedarf weitere Tickets und Pull Requests des Repositories ab. Sie bekommt dafür kein Token, das Dashboard liest für sie: höchstens 20 Abfragen je Antwort.
- **Antworten** erscheinen, während sie entstehen, samt allem, was die KI dafür liest. Hat die KI eine Auswahl für dich, zeigt sie ein Formular. Ein Klick darin schickt nur eine Nachricht.

Der Server spricht [AG-UI](https://docs.ag-ui.com) unter `POST /api/agui`, Formulare kommen als [A2UI 1.0](https://a2ui.org) mit dem Basiskatalog, siehe [DR-005](../../sys42/spec/wiki/decisions/DR-005-chat-ag-ui-und-a2ui.md).

## Modelle

- **Wählen:** unter dem Eingabefeld für den Chat, im Feature neben „Planung“ für den Lauf. Beide Wahlen sind getrennt und liegen in `~/.software-factory/settings.json`. Gesperrte Modelle stehen mit Grund in der Liste.
- **Copilot Fusion** überlässt GitHub die Wahl je Anfrage. Die Antwort nennt das Modell, das geantwortet hat. Welche Stufen es gibt, hängt vom Copilot-Tarif ab. High und Max ziehen mehrere Modelle heran und verbrauchen mehr. Entwürfe, die Fusion verwirft, können laut GitHub Änderungen hinterlassen. Die Gates prüfen den Worktree, trotzdem lohnt dort ein genauer Blick auf den Diff.
- **Eigene Anbieter (BYOK)** fügst du unter „Modelle verwalten …“ hinzu: OpenAI, Anthropic, Google Gemini, Azure OpenAI, Ollama und andere mit OpenAI-Schnittstelle. „Modelle abrufen“ prüft zugleich Adresse und Schlüssel. Prompts und gelesene Dateien gehen dann direkt an diesen Anbieter, und er rechnet ab.
- **Schlüssel** liegen in `~/.software-factory/providers.json`, unter Windows mit deinem Konto verschlüsselt (DPAPI), unter Linux und macOS lesbar nur für dich, aber unverschlüsselt. Die Oberfläche bekommt sie nie zurück.

## Refinement

- **Umfang:** An einem Feature gehören auch seine Stories zum Auftrag. Neue Stories und Chores entstehen nur unter diesem Feature, und Tickets ändern sich nur vor `Doing`. Den Status änderst nur du.
- **Security:** Abuse Stories und Threat Model schreibt der Security-Experte. Der Refinement-Agent zieht ihn hinzu, sobald die Abschnitte fehlen oder sich Story oder Kriterien ändern. Dieselben Experten prüfen später den Pull Request, dann mit dem Review-Skill.
- **Bugs** erreichen `Ready` erst, wenn sie unter „Verletzt: User Story oder Qualitätsanforderung“ eine vorhandene User Story (`#48`) oder Qualitätsanforderung (`QR-001`) nennen. Der Refinement-Agent bekommt dafür die Liste aller User Stories.

## Plan und Planreview überspringen

Beim Start eines Features wählst du unter „Planung“, ob der Run mit Plan und Planreview, nur mit Plan oder ganz ohne Planung läuft. Die Voreinstellung steht als `planning` in `factory/factory.config.json`: `mit-review`, `ohne-review` oder `ohne`. Ohne Plan leitet der Implementierungsagent das Vorgehen selbst ab und stellt fachliche Fragen, bevor er die Tests schreibt. Test first Gate, alle zwölf Reviews, Sandbox und deine Freigabe bleiben in jedem Fall.

## Pull Requests

Der Bereich zeigt alle offenen und die zuletzt erledigten Pull Requests mit Beschreibung, Checks, Kommentaren und Änderungen.

- **Zeilen markieren:** Text ziehen oder Zeilennummern anklicken, mit Umschalt mehrere. Mit der Tastatur gehen die Pfeiltasten, mit Umschalt erweitern sie. Die Markierung geht in den Chat und lässt sich kommentieren.
- **Review:** Kommentare zu Zeilen sind zuerst nur vorgemerkt, auch über ein Neuladen hinweg. Auf GitHub erscheinen sie gemeinsam, wenn du unter „Review“ freigibst, Änderungen verlangst oder nur kommentierst.
- **Merge:** immer per Rebase und erst nach einer Bestätigung. Fehlt etwas, steht der Grund da. Eigene Pull Requests lässt GitHub dich nicht freigeben, sie lassen sich nur als gekennzeichnete Ausnahme mergen ([CON-002](../../sys42/spec/wiki/constraints/CON-002-geschutzte-integration.md)). Pflicht-Checks umgeht auch die Ausnahme nicht.
- **Neue Commits:** Kommen welche dazu, während du liest, bleibt der alte Stand stehen, bis du den neuen ansiehst. So gibst du nichts frei, was du nicht gesehen hast.

Review und Merge laufen mit deiner Anmeldung bei `gh`. Die KI im Chat sieht Beschreibung, Kommentare und bis zu 150.000 Zeichen Diff, kann aber weder freigeben noch mergen. Ohne GitHub App tragen auch Pull Requests des Agenten deinen Namen und gelten hier als deine eigenen.

## Beschreibung der Pull Requests

Der Feature-Lauf füllt [`feature.md`](../../.github/PULL_REQUEST_TEMPLATE/feature.md) aus, bei englischer Oberfläche `feature.en.md`. Überschriften, Reihenfolge und eigener Text lassen sich dort ändern, die Platzhalter `factory:…` müssen bleiben. Fehlt einer, startet kein Run. `bug.md` und `chore.md` füllst du von Hand, solange es für Bugs und Chores keine Läufe gibt.

- **Kriterien** stehen im Wortlaut der Stories darin.
- **Spezifikation:** Der Agent ändert betroffene Seiten im selben PR, vor Tests und Code ([DR-006](../../sys42/spec/wiki/decisions/DR-006-spezifikation-im-selben-pull-request.md)). Akzeptanzkriterien gehören nicht dazu, sie stehen nur in User Stories. Fehlt dort eines, fragt der Agent dich, und du trägst es nach dem Run in der Story nach. Geänderte und entfernte Qualitätsszenarien findet die Factory durch Vergleich und stellt sie voran. Änderungen an Fließtext nennt sie nur als geänderte Seite.
- **Screenshots** nimmt `screenshotCommand` aus `factory/factory.config.json` nach jeder Umsetzung in der Sandbox auf, hier [`scripts/screenshots.ts`](../../scripts/screenshots.ts) gegen die Demo. Die Bilder liegen auf dem Branch `pr-screenshots` und sind so öffentlich wie das Repository. Löschst du den Branch, fehlen sie in allen PRs. Scheitert die Aufnahme zweimal, öffnet der PR ohne Bild und nennt den Grund.
- Die Sandbox sieht den Benutzerordner nicht. Deshalb lädt `setupCommand` vor dem ersten Agenten den Browser von Playwright in den Worktree. Misslingt das, läuft der Run ohne Bilder weiter.
- In der Aufnahme kann ein Feature-Lauf der Demo nichts pushen. Den Zustand nach dem Öffnen des PR zeigt sie deshalb nicht.

## Harness, Git und Pipelines

Drei Bereiche zeigen das Repository selbst. Alle lesen nur den letzten Commit, keine ungespeicherten oder persönlichen Dateien.

- **Harness:** die eingebauten Agenten mit Auftrag und Rechten, dazu Instructions, Agent-Dateien, Skills, Prompts, Hooks, MCP-Server und Einstellungen. An jeder Datei steht, ob die Factory sie lädt. Das sind heute nur `AGENTS.md` im Hauptordner, `factory/factory.config.json` und die Rego-Regeln unter `factory/policies/` ([Anleitung](../../packages/agent-runtime/README.md#regeln-eines-repositories)). `AGENTS.md` gilt in der Fassung des Start-Commits, und Agenten können den Harness nicht ändern. Arbeiten daran macht deshalb die Person selbst. Ändert sich das in `packages/agent-runtime`, muss `USED` in `server/harness.ts` mit.
- **Git:** `main` mit seinen Commits, Tasks und Änderungen. Der Abstand zu GitHub wird bei jedem Laden geprüft, geholt wird nichts.
- **Pipelines:** jeder Workflow unter `.github/workflows` als Graph aus Auslösern, Jobs und Schritten.

## Festlegungen, die die Spezifikation offen lässt

- Schlägt beim Start ein Statuswechsel fehl, nimmt das Dashboard die vorherigen zurück und verwirft den Worktree.
- Die Inhaltssperre steht als Label `inhalt-gesperrt` am Issue, damit sie ein Zurücksetzen auf `Ready` überlebt.
- Nach dem Öffnen des PR setzt das Dashboard Feature und Stories auf `In Review`, mit der Anmeldung der Person.
- Vor dem Push ersetzt das Dashboard die Arbeitscommits durch einen Commit je Story (`feat(#…)`, siehe CON-004). Eine Datei, die mehrere Stories ändern, erreicht ihren Endstand mit der letzten davon. Dort landen auch Korrekturen aus dem Review. Geprüft ist nur der Stand nach dem letzten Commit.
- Der PR verlinkt Stories und Tasks mit `Closes #…`. GitHub schließt sie beim Merge, egal ob im Dashboard oder auf GitHub. Das Feature schließt das Dashboard, sobald keine Story mehr offen ist. Läuft es gerade nicht, holt es das beim nächsten Start nach.
- Tasks werden erst kurz vor dem PR als Sub-Issues angelegt. Ein Fehler danach lässt sie offen unter ihrer Story stehen.
- Die Sprache der Oberfläche liegt in `~/.software-factory/settings.json`. Ihr folgen Commits, Antworten im Chat und Ticketentwürfe.
- Bei einer nicht autorisierten Änderung arbeitet der Run mit dem Story-Stand vom Start weiter und zeigt eine Warnung.
- Solange der Refinement-Agent zu einem Feature antwortet oder Vorschläge dazu geschrieben werden, startet es nicht.

## Noch nicht enthalten

- Meldungen des Servers, etwa Regelverstöße, fehlende Angaben und der Verlauf eines Runs, sind auch in der englischen Oberfläche deutsch. Die Überschriften der Ticketvorlagen bleiben deutsch, weil die Prüfung auf „Ready“ sie erwartet.
- In Pull Requests: Threads als erledigt markieren, Kommentare ändern oder löschen, Pull Requests schließen und der Vergleich einzelner Commits. Das geht auf GitHub.
- Skills und MCP-Server aus dem Repository, siehe Agentenruntime.
- Eigenständige Läufe für Bugs und Chores, Delegation an die Cloud.
- Die formale Prüfung der Gates. Sie stehen dafür als reine Funktionen in [`gates.ts`](../../packages/workflow/src/gates.ts).
- Runs überleben keinen Neustart des Dashboards. Branch, Worktree und PR bleiben erhalten.
- Gespräche liegen unter `~/.software-factory/conversations` und gehen nach einem Neustart weiter. Eine dabei unterbrochene Antwort lässt sich erneut anfordern. Übrig gebliebene Arbeitskopien löscht der nächste Start.
- Claude-Modelle liefern über GitHub Copilot längeren Text erst am Ende auf einmal. Die Stücke kommen schon so von GitHub, Werkzeugschritte erscheinen sofort.

## Tests

`npm test` prüft Ablauf und Server, `npm run test:e2e` Feature-Lauf und Chat im Browser samt WCAG-Regeln. Der Testbefehl in `factory/factory.config.json` läuft in der Sandbox. Dort gibt es kein Netz und `npx` nicht überall, deshalb ruft er Vitest direkt über `node` auf.

## Lizenzen

Die Factory steht unter [Apache-2.0](../../LICENSE). Fremde Bestandteile und ihre Lizenzen nennt [`NOTICE`](../../NOTICE).

Die Symbole stammen aus [Codicons](https://github.com/microsoft/vscode-codicons) von Microsoft, Lizenz CC BY 4.0.
