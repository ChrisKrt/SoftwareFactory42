---
id: CC-003
type: crosscutting-concept
title: Agentensicherheit und Nachvollziehbarkeit
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [crosscutting-concept]
category:
applies-to: []
drivers: []
decisions: []
state: target
superseded-by:
---

# Agentensicherheit und Nachvollziehbarkeit

> follows [[arc42]] (section 8)

## Concept

Tickets, Dokumente, Repositories und Tool-Ausgaben sind potenziell unvertrauenswürdige Eingaben. Prompt Injection, Secrets, Supply Chain, externe Zugriffe und Tool-Rechte sind im Threat Modeling zu berücksichtigen.

Kein Agent erhält Schreibrechte auf Issues oder Project-Felder und keiner ein GitHub-Token. Im Chat schlagen Agenten Änderungen vor; das Dashboard schreibt sie erst nach der Entscheidung der Person ([[RS-002-ticket-refinen-und-spezifikation-diskutieren]]). Tickets und Pull Requests liest es für sie, nur aus dem eigenen Repository und in begrenztem Umfang. Review-Agenten sind read-only. Die Runtime muss diese Grenzen technisch durchsetzen; andernfalls ist der betroffene Weg blockiert: lokal nach [[BB-003-lokale-agentenruntime]], Cloud nach [Ticket #76](https://github.com/ChrisKrt/SoftwareFactory42/issues/76).

Was ein Agent darf, steht in Rego-Regeln ([[DR-011-rego-regeln-mit-regorus-als-webassembly]]). Die Grundregeln bringt die Factory mit, ein Repository kann sie nur verschärfen.

Regeln, Agenten und Skills des Projekts gelten in der Fassung des Start-Commits und sind für Agenten schreibgeschützt. Änderungen daran macht vorerst die Person, nicht die Factory ([[QR-001-sicherheit-und-rechte]]).

Ebenso schreibgeschützt ist der Ordner `factory/` ([[DR-010-factory-als-ordner-und-npm-paket]]). Darin stehen Befehle, die die Factory ausführt, auch außerhalb der Sandbox.

Anforderungen, Issues, Änderungen, Tests, Releases und Risiken werden verlinkt. Vollständige Agenten-Trajectories und der Plan werden nicht dauerhaft gespeichert; der finale PR enthält eine knappe Review- und Testzusammenfassung. Anwendbare CRA-Pflichten benötigen eine belegte Kette Pflicht → Anforderung → Umsetzung → Prüf-/Betriebsnachweis; die Spezifikation allein ist kein Konformitätsnachweis.
