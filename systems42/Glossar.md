# Glossar-Entwurf – Software Factory

> Historischer Arbeitsentwurf, nicht weiter pflegen. Die Begriffe wurden als Entwürfe in das [systems42-Domänenbegriffsverzeichnis](../sys42/spec/index.md#domain-terms) übertragen. Maßgeblich für die weitere Pflege sind die typisierten Seiten.

Dieses Glossar definiert die gemeinsame Fachsprache der Software Factory. Die Begriffe sollen in systems42, GitHub-Issues, Dashboard, Tests und Agenten-Instructions gleich verwendet werden.

| Begriff | Definition | Verbindliche Verwendung |
| --- | --- | --- |
| **Software Factory** | Das Produkt, das den Entwicklungs- und Betriebslebenszyklus von Software mit GitHub und KI-Agenten unterstützt. Im ersten Inkrement verwaltet es sich selbst. | Nicht mit dem Dashboard allein gleichsetzen: Das Dashboard ist die Bedienoberfläche der Factory. |
| **Factory Dashboard** | Lokale, nur über localhost erreichbare UI zur täglichen Arbeit mit genau einem Factory-GitHub-Project. | Ist keine Datenquelle und hält keine eigene fachliche Datenbank. |
| **systems42** | Die Markdown-Spezifikation für systemweite Anforderungen, Architektur, Entscheidungen und Glossar. | Maßgebliche Quelle für systemweite, nicht für ticketbezogene Akzeptanzkriterien. |
| **GitHub Project** | Die GitHub-Ansicht und Quelle für Backlog-Status, Sprint/Iteration, Zuordnung und Planung. | Wird direkt über GitHub gelesen und geschrieben; `git pull` aktualisiert das Project nicht. |
| **Issue** | Ein dauerhaftes GitHub-Arbeitsobjekt mit Typ, Inhalt und Lebenszyklus. | Ticketbezogene Inhalte und Edit-Historie bleiben in GitHub. |
| **Feature** | Ein Parent-Issue, das zusammengehörige User Stories gruppiert. Der nutzbare Wert entsteht erst mit der gemeinsamen Umsetzung der Stories. | Kein eigenes Feature-Spec-Dokument; Anforderungen und Akzeptanzkriterien stehen in den Stories. |
| **User Story** | Ein rollenbezogenes Child-Issue, das eine gewünschte Interaktion und ihren Nutzen beschreibt. | Zielgranularität ist eine UI-Interaktion. Eine Story enthält Gherkin-Akzeptanzkriterien, genau zwei Abuse Stories und ein Threat Model. |
| **Akzeptanzkriterium (AC)** | Eine überprüfbare Bedingung, die das erwartete Verhalten einer Story beschreibt. | Jedes AC muss vor dem ersten Produktcode einem ausführbaren automatisierten Test zugeordnet sein. |
| **Abuse Story** | Ein konkretes Szenario, in dem ein Akteur eine Interaktion missbraucht oder eine Schutzannahme verletzt. | Jede User Story hat genau zwei Abuse Stories; das Threat Model kann zusätzliche Risiken enthalten. |
| **Threat Model** | Eine strukturierte Betrachtung von Bedrohungen, Schutzgütern und Vertrauensgrenzen einer Story. | Wird pro User Story erstellt und mit zugehörigen Threats und Maßnahmen verknüpft. |
| **Bug** | Ein Issue, das eine Abweichung vom erwarteten Verhalten dokumentiert. | Enthält beobachtetes und erwartetes Verhalten, Reproduktionsschritte und überprüfbare Fix-Kriterien. |
| **Chore** | Ein technisches oder organisatorisches Arbeitsobjekt ohne Änderung fachlicher Logik. | Wenn fachliches Verhalten geändert wird, ist die Arbeit als Feature oder Bug einzuordnen. |
| **Refinement** | Die Klärung und Vervollständigung eines Issues vor Beginn der Implementierung. | Refinement-Agenten dürfen innerhalb eines expliziten Auftrags Stories vor `Doing` bearbeiten. |
| **Ready** | Project-Status für eine vollständig refinierte Story, deren Akzeptanzkriterien testbar formuliert sind. | `Ready` bedeutet nicht, dass die Tests bereits im Repository liegen; der Agent erstellt und führt sie vor Produktcode aus. |
| **Doing** | Project-Status, der den Beginn der Arbeit an einer Story kennzeichnet. | Sperrt Story-Inhalte. Nur Product Owner oder Architecture Lead dürfen sie danach direkt ändern; eine solche Änderung invalidiert den laufenden Agenten-Run. |
| **Obsolete** | Ein nicht mehr gültiges Issue, das aus der aktiven Arbeit genommen wird. | Issue schließen und mit `obsolete` kennzeichnen; bei Bedarf als neue Story kopieren. Es ist kein regulärer Project-Status. |
| **Test-first-Gate** | Prozessschranke, die sicherstellt, dass automatisierte Akzeptanztests vor dem Produktcode ausführbar sind. | Fachlich erwartete Fehlschläge sind erlaubt; technische Ausführbarkeit ist Pflicht. Vor PR-Abschluss müssen die Tests bestehen. |
| **Agenten-Run** | Ein beauftragter, zeitlich begrenzter Ablauf von Planung, Implementierung und Reviews für ein Feature. | Der Plan und vollständige Trajectories werden nicht dauerhaft gespeichert; Ergebnisse werden im finalen PR zusammengefasst. |
| **Planreview** | Eine unabhängige Prüfung des flüchtigen Implementierungsplans durch einen zweiten Agenten. | Findings werden vor dem Test-first- und Implementierungsschritt bearbeitet; ungelöste fachliche Entscheidungen gehen an die verantwortliche Person. |
| **Review-Runde** | Ein vollständiger Durchlauf der zwölf Review-Linsen gegen denselben Branch-Stand. | Jede Linse hat einen read-only Agenten; elf laufen parallel, Security/Trust zuletzt. |
| **Security-Blocker** | Ein Security-Finding, das vor der Erstellung des finalen PR behoben werden muss. | Darf nicht durch einen Risk Score oder eine Agentenentscheidung übergangen werden. |
| **Feature-Branch** | Kurzlebiger Branch, auf dem alle Stories eines Features gemeinsam umgesetzt und geprüft werden. | Ein finaler Feature-PR wird erst nach abgeschlossener Agenten-Review-Schleife erstellt. |
| **Pull Request (PR)** | GitHub-Änderungsvorschlag für menschliches Review und geschützte Integration nach `main`. | Der Agent erstellt den finalen PR; mindestens eine menschliche Freigabe und erforderliche grüne Checks sind Pflicht. Merge erfolgt manuell per Rebase-and-merge. |
| **Ubiquitous Language** | Die konsistent verwendete Fachsprache eines Teams über Dokumentation, UI, Tickets, Tests und Kommunikation hinweg. | Neue zentrale Begriffe werden hier definiert, bevor sie in Artefakten unterschiedlich verwendet werden. |

## Statusbegriffe

Die Project-Statuswerte sind `Backlog`, `Ready`, `Doing`, `In Review` und `Done`. `Obsolete` wird separat durch geschlossenes Issue plus `obsolete`-Kennzeichnung abgebildet.
