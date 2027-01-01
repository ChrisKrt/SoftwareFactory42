# Software Factory – Konzept und Diskussionsgrundlage

Status: Entwurf auf Basis der bisherigen Anforderungen, keine fertige Architektur.

## 1. Vision

Eine Anwendung unterstützt ein Entwicklungsteam dabei, andere Anwendungen mit KI-Unterstützung über den gesamten Software Development Lifecycle (SDLC) hinweg zu entwickeln und zu betreiben. Sie verbindet Spec-driven Development, nachvollziehbare menschliche Entscheidungen und automatisierte Prüfungen.

**Leitgedanke:** Code ist eine Liability; Domänenwissen sowie System und Daten sind die Assets.

### Ziele

- Eine gemeinsame, durchsuchbare und diskutierbare Spezifikation.
- Arbeit in GitHub Projects planen und Tickets an eine KI delegieren.
- Agenten durch Planung, Implementierung, Review und Korrektur orchestrieren.
- Qualität, Sicherheit, Nachvollziehbarkeit und menschliche Verantwortung sicherstellen.
- Dokumentation und Auslieferung aktuell und überprüfbar halten.

### Erstes Inkrement

Das erste Produkt der Factory ist ein eigenständiges Dashboard zur Verwaltung der Software Factory selbst. Die KI-Funktionalität wird mit dem GitHub Copilot SDK bereitgestellt. Die Factory ist zunächst keine allgemeine Plattform für beliebige Teams oder Repositories; Erweiterbarkeit wird erst bei konkretem Bedarf betrachtet.

## 2. Grundlagen und Informationsquellen

- **systems42** ist der Standard, nach dem die Spezifikation aufgebaut ist. Er kombiniert req42 und arc42 zu 17 Abschnitten. Die Markdown-Dateien der Spezifikation sind die maßgebliche Quelle für Anforderungen und Architektur.
- **GitHub Projects** führt das Backlog. Das Backlog-Kapitel in re42 wird in GitHub Projects abgebildet. Issues und Project-Daten werden direkt über GitHub gelesen und geschrieben; `git pull` aktualisiert nur Repository-Dateien.
- Die **Spezifikation** als Markdown im Repository ist die Quelle für systemweite Anforderungen, Architektur und Glossar. GitHub User Stories sind die maßgebliche Quelle für ticketbezogenen Scope und Akzeptanzkriterien. Ein Feature steht als funktionale Anforderung (`FR-*`, `level: feature`) in der Spezifikation und als Feature-Issue zur Gruppierung seiner Stories in GitHub.
- Tickets, Spezifikation, Änderungen, Tests, Releases und Risiken werden verknüpft, nicht in einer Factory-Datenbank gespiegelt. Die Factory ist die UI; GitHub und das Repository bleiben die verbindlichen Datenquellen.
- Anforderungen, Architekturentscheidungen, Tickets, Änderungen, Tests, Releases und Risiken sollen nachvollziehbar miteinander verbunden sein.
- systems42 beschreibt die Schleifen Capture, Inspect und Resolve: Informationen erfassen, die Spezifikation prüfen und offene Punkte gemeinsam entscheiden.

### Verbindlicher Aufbau nach systems42

Die Spezifikation wird mit dem offiziellen systems42 Starter Kit als Markdown-Wiki unter `sys42/` geführt. `sys42/spec/index.md` katalogisiert die typisierten Seiten in `sys42/spec/wiki/`; Projektdaten stehen in `sys42/sys42.yaml`, die Methode und Seitentemplates unter `sys42/method/`. Die 17 Abschnitte sind thematische Sichten auf diese verknüpften Seiten, keine Aufforderung, 17 voneinander isolierte Dokumente anzulegen.

| Gruppe | Abschnitte |
| --- | --- |
| req42 Requirements | R1 Vision & Goals; R2 Functional Requirements; R3 Supporting Models; R4 Resources & Team(s); R5 Roadmap |
| arc42 Architecture | A1 Solution Strategy; A2 Building Block View; A3 Deployment View; A4 Runtime View; A5 Crosscutting Concepts |
| Gemeinsame Abschnitte | C1 Scope & Context; C2 Quality Requirements; C3 Constraints; C4 Stakeholders; C5 Domain Terms; C6 Decisions; C7 Risks & Assumptions |

Der Katalog der Spezifikation führt C5 als typisierte Domain-Term-Seiten unter `sys42/spec/wiki/domain-terms/`; er wird nicht durch ein einzelnes `Glossar.md` ersetzt. Seiten folgen dem Starter-Kit-Metamodell und den passenden Templates. Die Projektsprache ist Deutsch (`de`). Der Glossar-Entwurf wurde in typisierte Domain-Term-Seiten übertragen; die Seiten sind noch Entwürfe.

### Aufteilung zwischen Spezifikation und GitHub

Was dauerhaft gilt, steht in Markdown; was jemand abarbeitet und abschließt, ist ein GitHub-Issue.

| Inhalt | Spezifikation (Markdown) | GitHub |
| --- | --- | --- |
| Epics und Features | Was und warum, Priorität und Release (führend) | Feature-Issue mit Status; verlinkt die `FR-ID`, wiederholt den Text nicht |
| User Stories, Bugs, Chores | – | Issue mit Status, Sprint, Zuweisung und Arbeitsreihenfolge |
| Quality Requirements, Constraints | Vollständig | Nur Verweise aus Tickets auf die ID |
| Offene Fragen, Ideen und Widersprüche zur Spezifikation | – | Ticket ohne Status in der Inbox |

- Die Backlog-Sicht und Story Map des Standards systems42 enden auf Feature-Ebene; Stories zeigen GitHub und das Factory-Dashboard.
- Tickets sind echte GitHub-Issues, keine Draft-Items im Project, damit Commits sie referenzieren können.
- Der Standard systems42 wird möglichst unverändert genutzt. Ausnahmen: Fragen und Notizen sind Tickets in der Inbox statt `ISS-*`-Seiten und Dateien unter `sys42/spec/inbox/`. Features, Bugs und Chores passen betroffene Seiten direkt im selben PR an, in der Reihenfolge Kriterium, Test, Code. Projektregeln stehen in [sys42/custom/conventions.md](sys42/custom/conventions.md).
- Spezifikation und Code liegen in einem Repository, ohne Submodule.

### Ticketlebenszyklus

- Neue Tickets ohne Status liegen in der Inbox. Die verantwortliche Person macht daraus ein Feature, eine User Story, einen Bug oder ein Chore im `Backlog` oder lehnt sie mit Begründung ab.
- Features, User Stories, Bugs und Chores sind dauerhafte GitHub-Issues und werden in GitHub Projects geführt. Ein Feature-Issue gruppiert Child-Issues vom Typ User Story; Bugs und Chores sind eigenständige Issues und können bei Bedarf einem Feature zugeordnet werden.
- Die Issue Types lauten `Feature`, `User Story`, `Bug` und `Chore`. Die Anforderungen der Spezifikation bleiben in Markdown und werden aus Issues über stabile IDs bzw. Links referenziert.
- Story-Inhalte sind in Refinement und bis zum Status `Doing` bearbeitbar. Ab `Doing` dürfen nur Product Owner oder Architecture Lead Story-Inhalte direkt ändern. Solche Änderungen bleiben in der GitHub-Edit-Historie nachvollziehbar und machen den laufenden Agenten-Run ungültig.
- Eine Story kann bei zurückgestellter Arbeit wieder auf `Ready` gesetzt werden; das hebt den Inhalts-Lock nicht auf. `Obsolete` ist ein eigener Lebenszyklusfall: Issue schließen, mit `obsolete` kennzeichnen und bei Bedarf als neue Story kopieren.
- Refinement-Agenten dürfen innerhalb eines ausdrücklich gestarteten Refinement-Auftrags Stories vor `Doing` ohne Einzelbestätigung erstellen und bearbeiten. Planungs-, Implementierungs- und Review-Agenten ändern keine Issue- oder Project-Felder.
- Änderungen direkt in GitHub außerhalb des Dashboards werden erkannt und protokolliert. Autorisierte Product-Owner-/Architecture-Lead-Änderungen folgen denselben Regeln und invalidieren einen laufenden Run; andere direkte Änderungen werden als nicht autorisiert markiert. Änderungen werden nicht stillschweigend zurückgesetzt.
- Project-Statuswerte im ersten Inkrement: `Backlog`, `Ready`, `Doing`, `In Review`, `Done`. `Ready` bedeutet, dass Story und Akzeptanzkriterien vollständig refinert und testbar formuliert sind. Die menschliche Aktion zum Feature-Start setzt Parent und startbereite Child-Stories auf `Doing`.

### Formate und Vorgehensweisen

- **Spec-driven und ATDD-driven:** Jede Story hat Gherkin-Akzeptanzkriterien. Vor dem ersten Produktcode muss jedes Kriterium einem ausführbaren automatisierten Test zugeordnet sein. Der Agent erstellt und führt die Tests zu Beginn des Runs aus; ein fachlich erwartetes Fail ist erlaubt, technische Ausführbarkeit ist Pflicht. Erst danach beginnt er mit Produktcode. Ausnahmen sind nicht vorgesehen; Gherkin allein ist kein ausführbarer Test.
- **Open Knowledge Format (OKF):** OKF wird hier nur als YAML-Frontmatter-Header für Markdown-Artefakte betrachtet. Es begründet keine zusätzliche Wissensbasis und ersetzt weder Spezifikation noch GitHub Projects.
- **Agent Trajectory Interchange Format (ATIF) und Open Factory Spec:** Nur aufnehmen, wenn eine einfache Integration mit Copilot SDK und GitHub ohne nennenswerten Zusatzaufwand möglich ist. Andernfalls bleiben beide außerhalb des Scopes.
- **Proof-Driven Development (PDD):** Formale Verifikation ist für kritische Invarianten Pflicht; das PDD Kit ist bevorzugt, aber nicht zwingend. Für die Factory sind zuerst Story-Lifecycle und Rollenrechte, die Invalidierung geänderter Runs, das Test-first-Gate und die PR-/Merge-Gates formal zu modellieren. Die formale Prüfung blockiert einen PR, wenn die Änderung diese Invarianten betrifft. ATDD bleibt für alle Akzeptanzkriterien verpflichtend und wird durch PDD nicht ersetzt.

## 3. Team und Verantwortung

| Rolle                             | Verantwortung                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Fachliche Leads                   | Product, Architektur, Security, UI/UX und DevOps unterstützen und beraten in ihrem Bereich.                 |
| Entwickelnde                      | Arbeiten bei der Umsetzung gleichberechtigt; übernehmen Tickets und delegieren diese gegebenenfalls an KI. |
| Verantwortliche Person pro Ticket | Entscheidet über die Umsetzung und bleibt für Ergebnis und Code verantwortlich, auch bei KI-generierter Arbeit. |
| KI-Agenten                        | Bereiten Entscheidungen vor, stellen Rückfragen und führen autorisierte Arbeiten und Prüfungen aus.        |

Entscheidungen zur Umsetzung liegen bei der verantwortlichen entwickelnden Person. Das Konzept schreibt keine allgemeine Lead-Freigabe vor. Product Owner und Architecture Lead dürfen Story-Inhalte auch nach `Doing` ändern; eine solche Änderung invalidiert den betroffenen Run und erfordert einen Neustart mit aktuellem Kontext.

## 4. Arbeitsobjekte

### Feature

- Ein Feature ist ein Parent-Issue zur Gruppierung seiner User Stories. Der nutzbare Wert entsteht **erst gemeinsam** mit den zugehörigen Stories.
- Das Feature wird als Einheit umgesetzt und ausgeliefert; im ersten Inkrement erhält es einen gemeinsamen Feature-Branch und einen finalen PR.
- Mockups können als GitHub-Issue-/PR-Anhang oder stabiler externer Link geführt werden, nicht als große Dateien im Repository. Sie sind Designhilfen, keine dauerhafte Feature-Spezifikation.
- Ein Feature kann vorbereitende Chores enthalten.

### User Story

- Jede User Story bezieht sich auf eine rollenbasierte Persona. Gewünschte Granularität: Jede UI-Interaktion, etwa ein Button-Klick, ist eine User Story.
- Jede Story benötigt Gherkin-Akzeptanzkriterien, genau zwei Abuse Stories und ein Threat Model bzw. zugehörige Threats.
- Sicherheitsakzeptanzkriterien können zusätzlich aufgenommen werden. Ein geeignetes Formulierungsmuster für Threats ist auszuwählen.

### Bug und Chore

- Bugs und Chores werden grundsätzlich nicht wie User Stories zu Features gruppiert; vorbereitende Chores können einem Feature zugeordnet sein.
- Ein Bug verweist auf die verletzte User Story, die verletzte Qualitätsanforderung (`QR-*`) oder beides. Ohne gültigen Verweis wird er nicht `Ready`.
- Schlug kein bestehendes Kriterium fehl, kommt ein neues hinzu: ein Akzeptanzkriterium an der User Story oder ein messbares Qualitätsszenario an der Qualitätsanforderung. Features haben keine eigenen Akzeptanzkriterien.
- Ein Chore ändert keine fachliche Logik.
- Bugs und Chores können eigenständig bearbeitet werden.

### Anforderungen und Abhängigkeiten

| Art                                 | Bedeutung                                             | Gewünschte Regel                                                                |
| ----------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| Fachliche / funktionale Anforderung | Beschreibt benötigtes fachliches Verhalten.           | Ausgangspunkt für fachlich begründete Anforderungen.                            |
| Constraint                          | Nicht verhandelbare, teuer zu ändernde Randbedingung. | Nur vorhanden, wenn eine fachliche Anforderung ihn bedingt.                     |
| Qualitätsanforderung                | Architektur- bzw. nicht funktionale Anforderung.      | Nur vorhanden, wenn eine fachliche Anforderung oder ein Constraint sie bedingt. |

Die Regeln sind als gewünschte Modellierungsregeln festgehalten; ihre Anwendbarkeit auf systemweite, regulatorische oder von außen vorgegebene Anforderungen ist noch zu diskutieren.

## 5. Fach- und Lösungsarchitektur

- Domain-driven Design mit expliziten Business-Invarianten und gemeinsamer Fachsprache.
- Jeder Bounded Context soll einem möglichst eigenständigen Modul entsprechen; Information Hiding und geringe Kopplung sind wichtig.
- Plugin-Architektur, Shells, Microfrontends, Module Federation und Backend-for-Frontend sind keine Factory-Anforderungen. Solche Entscheidungen gehören in projektspezifische Skills oder Instructions und werden nur bei konkretem Bedarf getroffen.
- Personas sind rollenbasiert. Das Frontend erhält Berechtigungen, nicht Rollen.
- Die erste Dashboard-Version läuft lokal pro Nutzer, bindet nur an Loopback und verwendet die bestehende `gh auth`-Anmeldung. Eine eigene Datenbank oder zentrale Multi-Tenant-Runtime ist nicht vorgesehen.

### Querschnittsthemen

Product/Business, Architektur, Security, UI/Accessibility/UX, Persistenz sowie DevOps/CI/CD/Deployment sind übergreifend zu berücksichtigen. Weitere Linsen können hinzukommen.

## 6. Gewünschte Anwendung

Ein eigenständiges Dashboard für die Factory selbst. Im ersten Inkrement ist es die vollständige tägliche Arbeitsoberfläche für genau ein Factory-GitHub-Project; Projekt-Schema und GitHub-Organisationsverwaltung bleiben in GitHub.

1. Das GitHub-Project mit Backlog-, Kanban- und Sprint-Sichten vollständig für die tägliche Arbeit bedienen: Issues anlegen und verknüpfen, Story-Inhalte im erlaubten Status bearbeiten, Status/Assignee pflegen, obsolete Stories schließen und kopieren.
2. Spezifikation ansehen, durchsuchen und mit KI diskutieren. Lokale Repository-Dateien werden nicht automatisch aktualisiert: vor einem Agentenstart muss der Nutzer `main` selbst aktualisieren; ein veralteter oder dirty Checkout blockiert den Dispatch.
3. Ein Feature mit allen Child-Stories auswählen und als Einheit bearbeiten lassen: **Lokal ausführen** (Copilot SDK im Hintergrund, eigener Worktree je Feature; erstes Inkrement) oder **An Cloud delegieren** (Copilot Cloud Agent; später, langfristiges Ziel).
4. Den Agenten anhand der Feature-/Story-Issue-IDs, verknüpfter Seiten der Spezifikation, Repository-Instructions/Skills und des geprüften `main`-Commits mit Kontext versorgen. Beide Wege erhalten denselben Auftrag und nutzen nur Werkzeuge, Skills und MCP-Server, die das Repository vorgibt; persönliche lokale Konfiguration wird nicht verwendet. Ein erforderliches, nicht verfügbares Tool führt zu einem sichtbaren Abbruch statt zu einem stillen Ersatz.
5. Grobe Run-Phasen und PR-/Check-Status zeigen. Pläne und vollständige Agent-Trajectories werden nicht dauerhaft gespeichert; Ergebnisse werden im finalen PR zusammengefasst.
6. Reviews, Findings, Tests, Risiken und menschliche Freigaben nachvollziehbar darstellen.

Das Dashboard wird selbst gebaut (das Dashboard des Standards systems42 dient nur zur Orientierung) und nutzt das GitHub Copilot SDK für UI-Unterstützung, Refinement und lokale Läufe. Die lokale UI bindet nur an localhost und verwendet `gh auth`; sie hält keine eigene fachliche Datenbank. Die angemeldete Person startet und verantwortet jeden Run. Agenten erhalten minimale Rechte pro Phase; fehlende technische Durchsetzung ist ein Go/No-go-Problem für den betroffenen Ausführungsweg, keine Erlaubnis zur Rechteausweitung.

Lokale Läufe nutzen die Sandbox des Copilot SDK (`permissions.sandbox`). Shell-Befehle werden zusätzlich durch die Person bestätigt. Die Sandbox ist keine VM und kein Container, und die eingebauten Dateiwerkzeuge halten die Richtlinie nur nach bestem Bemühen ein.

## 7. Agentischer Arbeitsablauf

1. **Refinement:** Der Refinement-Agent unterstützt die Ticket-Diskussion über das lokale Copilot SDK. Innerhalb eines explizit gestarteten Refinement-Auftrags kann er Issues vor `Doing` ohne Einzelbestätigung erstellen und bearbeiten.
2. **Dispatch und Lock:** Die menschliche Aktion „Feature starten“ setzt das Parent-Feature und alle startbereiten Child-Stories auf `Doing` und startet den Run (lokal oder in der Cloud). Der Statuswechsel wird der handelnden Person zugerechnet. Story-Inhalte sind danach gesperrt, außer für Product Owner und Architecture Lead.
3. **Planung:** Nach dem Dispatch, aber vor der Implementierung, erstellt ein Planungsagent einen nicht dauerhaft gespeicherten Plan. Ein separater Planreview-Agent prüft ihn; Findings werden bearbeitet und erneut geprüft. Die Person darf beim Start das Planreview oder Plan und Planreview überspringen; ohne Plan stellt der Implementierungsagent offene fachliche Fragen vor den Tests. Bei ungelösten fachlichen Entscheidungen wird an die verantwortliche Person eskaliert.
4. **Kontextübergabe:** Übergeben werden Feature-/Story-Issue-IDs, verknüpfte Seiten der Spezifikation, Repository-Instructions/Skills und der geprüfte `main`-Commit. Der Agent liest diese Quellen selbst. Persönliche lokale MCP-Server werden nicht verwendet; ein notwendiges, nicht verfügbares Tool führt zum Abbruch.
5. **Test-first:** Der Implementierungsagent arbeitet auf einem kurzlebigen Feature-Branch. Er erstellt zuerst ausführbare Tests für alle Akzeptanzkriterien und führt sie aus. Fachlich erwartete Fehlschläge sind erlaubt; technische Ausführbarkeit muss belegt sein, bevor Produktcode geschrieben wird.
6. **Implementierung:** Der Agent implementiert das Feature mit allen Child-Stories als Scope. Planungs-, Implementierungs- und Review-Agenten ändern keine Issue- oder Project-Felder.
7. **Reviews:** Pro Runde laufen die zwölf Review-Karten jeweils als eigener read-only Agent gegen denselben Branch-Stand. Elf Nicht-Security-Linsen laufen parallel; Security/Trust ist die letzte Prüfung der Runde. UI/UX, Performance, fachliche Korrektheit und Patterns werden passenden Karten zugeordnet.
8. **Aggregation und Korrektur:** Findings werden den Stories/Anforderungen zugeordnet und dem Implementierungsagenten übergeben. Nur dieser Agent schreibt Fixes. Danach beginnt eine neue vollständige Review-Runde.
9. **Wiederholung und Handoff:** Es gibt keine feste Obergrenze für Runden. Bei wiederholten unveränderten Findings, fehlendem Fortschritt oder Agent-/Tool-Fehler stoppt die Automation und übergibt Branch und Befunde an die verantwortliche Person. Ein ungelöster Security-Blocker verhindert den finalen PR.
10. **PR:** Erst wenn die Review-Schleife mergefähig ist, eröffnet der Agent selbst den finalen PR. Es gibt keinen Draft-PR während der Agenten-Reviews. Der PR dient dem menschlichen Review; eine knappe Zusammenfassung der Reviews und Tests bleibt erhalten, vollständige Trajectories nicht.
11. **Menschliche Entscheidung:** Mindestens eine Freigabe der verantwortlichen Person ist erforderlich. `main` ist geschützt; erforderliche ATDD-/CI-Checks müssen grün sein. Es gibt keine automatischen Merges.
12. **Abschluss:** Die Person führt den Rebase-and-merge aus. Er schließt die im PR verlinkten Stories und Tasks und setzt sie auf `Done`. Das Feature schließt die Factory, sobald keine seiner Stories mehr offen ist.

Bei Problemen sollen Agenten **Shift Left** anwenden: Ursachen und Prävention möglichst früh im Prozess adressieren, statt lediglich Symptome zu behandeln.

### Review-Linsen

Als Ausgangspunkt dienen die zwölf Review-Karten von [Dhodrajs `see-the-change`](https://github.com/Dhodraj/skills/blob/main/review/see-the-change/references/cards.md):

1. Verhalten und Schnittstellen.
2. Reichweite und betroffene Aufrufer.
3. Design und Komplexität.
4. Wiederverwendung.
5. Externe Annahmen über Tools, Bibliotheken und Konfiguration.
6. Daten und gespeicherter Zustand.
7. Security und Vertrauensgrenzen.
8. Betrieb, Fehlerfälle und Wiederholbarkeit.
9. Tests und ihre Aussagekraft.
10. Anforderungen und Scope.
11. Aussagen in Dokumentation und Änderungsbeschreibung.
12. Projektregeln und Accessibility.

Für jede Linse läuft pro Review-Runde ein eigener Agent; alle zwölf Karten laufen bei jeder codeverändernden Feature-, Bug- oder Chore-Änderung. Reine Dokumentations-/Metadatenänderungen erhalten passende Prüfungen statt automatisch zwölf Code-Reviews. UI/UX, Performance, fachliche Korrektheit und Code-/Design-Patterns werden den passenden Karten zugeordnet. Jeder Agent dokumentiert, was geprüft wurde, welche Findings belegt oder offen sind und was nicht geprüft wurde.

Der Security-Agent ist **der letzte Agent jeder vollständigen Review-Runde**. Findings werden strukturiert übergeben, bleiben während des Runs verfügbar und werden im finalen PR knapp zusammengefasst. Nicht-blockierende offene Findings benötigen eine begründete menschliche Akzeptanz; Security-Blocker müssen behoben sein.

### Sicherheit der Agenten und der Factory

Neben der Security des entstehenden Produkts wird die Factory selbst betrachtet. Grundlage für Threat Modeling und Maßnahmen ist das [OWASP GenAI Security Project](https://genai.owasp.org/), insbesondere die [OWASP Top 10 for Agentic Applications](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/).

- Unvertrauenswürdige Inhalte aus Tickets, Dokumenten, Repositories und Tool-Ausgaben als mögliche Prompt-Injection-Quelle behandeln.
- Agenten, Subagenten und Tools pro Phase mit minimal notwendigen Rechten und klaren Vertrauensgrenzen ausstatten. Refinement erhält Issue-Schreibrechte; Plan/Implementierung/Review erhalten keine Issue-/Project-Schreibrechte. Diese Trennung muss technisch durchgesetzt werden.
- Besonders folgenreiche Aktionen und Zugriffe auf externe Systeme kontrollieren und gegebenenfalls menschlich freigeben lassen.
- Secrets und sensible Daten schützen; Protokolle und mögliche Trajectories zugriffsbeschränken und datenminimierend gestalten.
- Agenten-Skills, Abhängigkeiten, Integrationen und Tool-Ausgaben als Teil der Supply Chain und des Threat Models betrachten.
- Schreibzugriffe außerhalb des Dashboards werden erkannt, protokolliert und gemeldet, aber nicht still zurückgesetzt. Autorisierte Product-Owner-/Architecture-Lead-Änderungen invalidieren den laufenden Run; andere direkte Änderungen werden als nicht autorisiert markiert.
- Sicherheitsannahmen, Prüfungen, Vorfälle und verbleibende Risiken nachvollziehbar dokumentieren. Jeder Ausführungsweg muss die Rechte- und Pre-PR-Review-Anforderungen erfüllen; diese Fähigkeit ist je Weg ein hartes Go/No-go-Kriterium.

## 8. Branching und Commits

- Zielbild: Trunk-based Development mit kurzlebigen Arbeitszweigen.
- Pro Feature gibt es einen kurzlebigen Feature-Branch. Im ersten Inkrement gibt es keine separaten Story-Branches; ein Feature wird gemeinsam in einem finalen PR integriert.
- Bugs und Chores können unabhängig bearbeitet werden und erhalten jeweils einen kurzlebigen Branch und PR.
- Auf `main` gibt es je User Story, Bug oder Chore genau einen Commit:
  - `feat(#<User Story>): <Titel der User Story>`
  - `fix(#<Bug>): <Titel des Bugs>`
  - `chore(#<Chore>): <Titel des Chores>`
- Im Text des Commits stehen eine Beschreibung und die Tasks als `task(#<Task>): <Titel der Task>`. Tasks sind die Todos des Implementierungsagenten und seiner Subagenten, jede mit eigenem GitHub-Issue unter ihrem Ticket.
- Die Sprache der Commits folgt der Sprache der Oberfläche. Ein Pflicht-Check vergleicht die Commits eines PR mit ihren Issues.
- `main` erlaubt keine direkten Pushes. PRs benötigen mindestens eine menschliche Freigabe und die erforderlichen grünen Checks.
- Der menschliche Merge erfolgt manuell per GitHub **Rebase and merge**, damit die Historie linear bleibt und der geschützte PR-Weg eingehalten wird. Squash- und Auto-Merge sind nicht vorgesehen.

Vor jedem Dispatch prüft das Dashboard den lokalen `main`-Stand. Ein veralteter oder dirty Checkout blockiert den Start; Pull und Bereinigung erfolgen ausdrücklich durch den Nutzer.

## 9. Pull Requests

Der finale PR wird vom Agenten erst nach Abschluss der internen Review-Schleife erstellt und dient der menschlichen Freigabe. Seine Beschreibung folgt einer Vorlage im Repository, je eine für Features, Bugs und Chores. Ein Abschnitt, der nicht zutrifft, sagt das. Der PR enthält mindestens:

- Beschreibung und betroffene Tickets bzw. Anforderungen.
- Schritte zum Nachvollziehen von Hand, mit den Gherkin-Kriterien im Wortlaut.
- Screenshots mit Erklärung, was sich geändert hat.
- Was technisch noch zu prüfen ist.
- Annahmen, die der KI-Agent getroffen hat.
- Anpassungen an der Spezifikation im selben PR, etwa fehlende Qualitätsszenarien und Business-Invarianten. Geänderte bestehende Szenarien stehen hervorgehoben voran.
- Bei Bugs die verletzte User Story oder Qualitätsanforderung und das fehlgeschlagene oder neue Kriterium.
- Hinweise auf fehlgeschlagene Akzeptanztests oder Abweichungen von den Akzeptanzkriterien.
- **Most critical change:** wichtigste bzw. kritischste Änderung.
- Einschätzung des **Blast Radius**: betroffene Bereiche und mögliche Auswirkungen.
- **Risk Score** als zusätzliche Information für die menschliche Merge-Entscheidung, nicht als automatische Freigabe.
- Eine knappe Zusammenfassung aller Review-Linsen, relevanter Prüfergebnisse und verbleibender nicht-blockierender Findings; keine vollständigen Agenten-Transkripte.

Ein Security-Blocker oder fehlgeschlagene erforderliche Checks verhindern die PR-Erstellung bzw. den Merge. Die verantwortliche Person muss mindestens einmal freigeben und bleibt für die manuelle Merge-Entscheidung verantwortlich.

## 10. Fitness Functions, Quality Gates und Pipelines

- Fitness Functions umfassen automatisierte **und manuelle** Prüf- und Beobachtungsmechanismen.
- Nicht jede Fitness Function ist ein Quality Gate. Quality Gates sind ausdrücklich definierte, entscheidungsrelevante Schranken.
- Alle Akzeptanzkriterien müssen vor Produktcode durch automatisiert ausführbare Tests abgedeckt sein; vor PR-Abschluss müssen diese Tests bestehen.
- Formale Prüfung der PDD-Invarianten ist ein Pflicht-Check, wenn die Änderung Story-Lifecycle, Rollenrechte, Run-Invalidierung, Test-first oder PR-/Merge-Gates betrifft.
- Agenten-Review-Schleife, erforderliche CI-/ATDD-Checks, eine menschliche Freigabe und geschütztes `main` sind verpflichtende PR-Gates. Automatisches Merging ist ausgeschlossen.
- Beispiele: Tests, Architekturregeln, manuelle Prüfungen, Monitoring und Trends wie sinkende Codezeilen in einem Legacy-Modul. Konkrete Schwellenwerte und Aussagekraft sind festzulegen.
- Build Policies und Quality Gates sollen zum jeweiligen Risiko und Prozessschritt passen.

### Gewünschte Pipelines / Workloads

| Pipeline                   | Zweck / Vorgabe                                                                  |
| -------------------------- | -------------------------------------------------------------------------------- |
| PR-Merge-Pipeline          | Änderungen und erforderliche Policies vor dem Merge prüfen.                      |
| Regression-Pipeline        | Nachts umfassendere Regressionen prüfen.                                         |
| Release-Candidate-Pipeline | Release Candidates prüfen; Release Candidates sind ausschließlich Tags.          |
| Release-Pipeline           | Versionierte Releases erstellen.                                                 |
| Deployment-Pipeline        | Deployment anhand derselben Schritte wie die Installationsanleitung durchführen. |

Diese Abläufe können auch bedingte Stages einer Pipeline sein. Deployment und Admin Guide sollen nicht auseinanderlaufen; konkrete Umsetzung und Nachweis der Übereinstimmung sind offen.

- Versionierung nach Semantic Versioning.
- Dependabot oder eine geeignete Alternative für Abhängigkeiten.
- Dependency-Track für `main`, Release Candidates und Releases; Datenfluss, Scan-Zeitpunkte und Aufbewahrung sind offen.

## 11. Dokumentation und Nachweise

Dokumente sollen **strukturiert, schlank und prägnant** sein, keine Essays.

- Spezifikation mit Anforderungen, Qualitätsanforderungen, Constraints, Architektur, Entscheidungen, Risiken und Annahmen.
- Business-Invarianten und Domänenbegriffe.
- Ein verbindliches Domänenbegriffsverzeichnis unter `sys42/spec/wiki/domain-terms/`; Seiten werden im `sys42/spec/index.md` katalogisiert und per PR gepflegt. Stories und UI verlinken auf Begriffe statt eigene Definitionen zu duplizieren.
- GitHub-Issue-Formulare für Feature, User Story, Bug und Chore unter `.github/ISSUE_TEMPLATE/`.
- Designdokumentation: `Design.md` und Storybook; React, shadcn und Komponentenbibliotheken sind mögliche, noch zu prüfende Grundlagen.
- Moderne Web-Guidance von Google und Tablet-first als gewünschte Gestaltungsgrundlage; konkrete Standards sind zu wählen.
- Admin Guide einschließlich Installationsanleitung sowie User Guide.
- Die Software Factory ist zunächst nur für interne Nutzung vorgesehen. Vor einer Konformitätsaussage ist zu bestimmen, welche CRA-Pflichten für dieses Produkt tatsächlich gelten.
- Für jede anwendbare CRA-Pflicht wird eine Rückverfolgbarkeitskette geführt: Pflicht → Anforderung der Spezifikation → Umsetzung → Prüf-/Betriebsnachweis. Die Spezifikation allein ist kein Konformitätsnachweis.
- Mockups werden bei Bedarf als GitHub-Issue-/PR-Anhang oder stabiler externer Link geführt, nicht im Git-Repository.

Agenten verwenden die normalen, im Repository deklarierten Werkzeuge, MCP-Server und Skills, soweit der Ausführungsweg sie unterstützt. Lokale persönliche MCP-Server werden nicht verwendet. CVE-Scans und Dependency-Track laufen in der Pipeline. Schreibrechte sind pro Phase minimal zu vergeben und technisch durchzusetzen.

### Ubiquitous Language und Glossar

Das Glossar ist ein verbindlicher Teil der Spezifikation und wird per PR gepflegt. Jeder zentrale Domänenbegriff erhält eine eindeutige Definition; Synonyme, abweichende Bedeutungen und ungeklärte Begriffe werden kenntlich gemacht. UI, Tickets, Dokumentation, Tests und Agenten-Instructions verwenden diese Begriffe konsistent.

## 12. Vor Implementierung zu validieren

1. **Initialisierung der Spezifikation:** Das `sys42/`-Verzeichnis des offiziellen Starter Kits v0.9.0 und erste typisierte Spezifikationsentwürfe sind vorhanden. Der Arbeitsbereich ist noch kein Git-Repository; die vollständige Starter-Kit-Installation einschließlich Agent-Skills und Bootstrap ist daher noch offen. Keine 17 freien Ersatzdokumente neben dem Starter-Kit-Schema anlegen.
2. **Harter Spike lokal (zuerst):** Mit dem Copilot SDK prüfen, ob ein Lauf nur Repository-Vorgaben nutzt, die Sandbox unter Windows Zugriffe außerhalb des Worktrees verhindert, Shell-Befehle bestätigt werden müssen und der Ablauf mit Planreview und zwölf Reviews möglich ist. Fehlt ein Muss-Kriterium, wird der MVP blockiert.
3. **Harter Spike Cloud (vor „An Cloud delegieren“):** Prüfen, ob der GitHub-gehostete Copilot-Agent den Parent-Feature-/Child-Story-Kontext, Repository-Instructions/Skills, einen Feature-Branch, Planungsagent plus Planreview sowie zwölf read-only Review-Agenten vor PR-Erstellung unterstützt. Zusätzlich technisch nachweisen: minimale Rechte pro Phase, keine Issue-/Project-Schreibrechte in Plan/Implementierung/Review, finalen PR erst nach Reviews und nachvollziehbare auslösende Person. Fehlt ein Muss-Kriterium, wird die Cloud-Delegation blockiert; kein Wechsel zu Kagent oder breiteren Rechten ohne neue Entscheidung.
4. **CRA-Anwendbarkeit:** Für die interne Factory bestimmen, welche konkreten CRA-Pflichten gelten und welche Nachweise erforderlich sind. Keine Konformitätsaussage ohne geprüfte Anwendbarkeit und belegte Rückverfolgbarkeit.
5. **GitHub-Konfiguration:** Vor Umsetzung verifizieren, dass das Ziel-Repository Issue Types, Parent-/Child-Issues und Project-Felder für Status, Sprint/Iteration und Zuordnung unterstützt. Falls Issue Types nicht verfügbar sind, werden dafür Labels genutzt; es entsteht keine zweite Backlog-Quelle.
6. ATIF und Open Factory Spec bleiben außerhalb des MVP, sofern sie nicht ohne nennenswerten Zusatzaufwand mit Copilot SDK und GitHub integrierbar sind.

## Quellen

- [systems42](https://systems42.org/) – Spezifikation, 17 Abschnitte und agentische Schleifen.
- [systems42 Starter Kit](https://github.com/systems42-org/systems42) – offizielle Wiki-Struktur, Metamodell, Templates und Bootstrap.
- [VS Code: Agent Skills](https://code.visualstudio.com/docs/agent-customization/agent-skills) – Skill-Konzept und unterstützte Installation.
- [Open Knowledge Format](https://github.com/open-knowledge-format/open-knowledge-format) – offenes Format für Wissens-Bundles; Nachfolger des ursprünglichen Google-Cloud-Repositories.
- [ATIF](https://docs.harborframework.com/agents/atif) – Format und Hinweise zur Unterstützung von Agent-Trajectories.
- [Open Factory Spec](https://github.com/warpdotdev/open-factory-spec) – deklarative Beschreibung einer Software Factory.
- [GitHub Next: Proof-Driven Development Kit](https://github.com/githubnext/pdd-kit) – Agenten-Skills und Werkzeuge für formale Verifikation.
- [Dhodraj: see-the-change](https://github.com/Dhodraj/skills/tree/main/review/see-the-change) – Review-Karten und nachvollziehbare Findings.
- [OWASP GenAI Security Project](https://genai.owasp.org/) – Sicherheitsleitlinien für generative und agentische KI.
