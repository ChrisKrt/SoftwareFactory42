---
name: bug-zuordnen
description: Ordnet einen Bug der verletzten User Story oder Qualitätsanforderung (QR-*) zu und formuliert das fehlende Kriterium. Nutzen beim Anlegen, Refinen oder Beheben eines Bugs, oder wenn ein Bug nicht „Ready“ werden kann.
---

# Bug zuordnen

Jeder Bug verletzt eine User Story, eine Qualitätsanforderung oder beides. Ohne diesen Verweis fehlt der Maßstab, woran man die Korrektur misst.

## 1. Maßstab bestimmen

Frage: Was wurde versprochen und nicht gehalten?

| Verletzt ist | Verweis | Beispiel |
| --- | --- | --- |
| Verhalten: Die Anwendung tut etwas anderes als vereinbart | User Story, `#Nummer` | Anmelden mit richtigem Passwort schlägt fehl |
| Qualität: Sie tut das Richtige, aber unsicher, zu langsam, schwer bedienbar oder unzuverlässig | Qualitätsanforderung, `QR-…` | Ohne Anmeldung sind Daten lesbar; Anmelden dauert 20 Sekunden |

Trifft beides zu, nenne beides. Ein Feature (`FR-*` oder Feature-Issue) genügt nie, denn Features haben keine Akzeptanzkriterien.

## 2. Suchen

- User Stories, auch geschlossene: `gh issue list --state all --search "type:\"User Story\" <Stichwort>"`. Ohne Zugriff auf GitHub nimm die Liste im Auftrag.
- Qualitätsanforderungen: `sys42/spec/wiki/quality-requirements/`.

Lies die Kandidaten ganz. Ein ähnlicher Titel reicht nicht.

## 3. Kriterium festhalten

- **Ein bestehendes schlug fehl:** zitiere es im Wortlaut. Ein neues ist nicht nötig.
- **Keines deckt den Fehler ab, User Story:** ein neues `Scenario:` mit Given, When und Then. Es gehört in die User Story.
- **Keines deckt den Fehler ab, Qualität:** ein Szenario auf der Seite `QR-*`, im selben Pull Request wie die Korrektur:

```markdown
**Scenario (Q42 quality scenario).** Titel

- **Source.** wer oder was es auslöst
- **Stimulus.** was passiert
- **Environment.** unter welchen Bedingungen
- **Response.** was das System tut
- **Measure.** Zahl oder klare Ja/Nein-Prüfung
```

Das Kriterium beschreibt das gewünschte Ergebnis, nicht die Korrektur. Zuerst kommt der Test dazu, und er muss vor der Korrektur fehlschlagen.

## 4. Eintragen

Im Bug steht unter `### Verletzt: User Story oder Qualitätsanforderung` je Verweis eine Zeile, zum Beispiel `- #48` oder `- QR-001`. Die Überschrift bleibt genau so, das Dashboard prüft sie.

## Wenn nichts passt

Rate nicht und nimm nicht das nächstbeste Ticket. Schlage der Person eine neue User Story oder Qualitätsanforderung vor und begründe, was fehlt. Sie entscheidet. Ändere eine User Story in GitHub nur, wenn die Person es beauftragt hat.
