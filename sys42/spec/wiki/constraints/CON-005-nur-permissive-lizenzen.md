---
id: CON-005
type: constraint
title: Nur permissive Lizenzen
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[DR-008-copilot-sdk-als-einziges-agenten-sdk]]"]
tags: [constraint]
category: organizational
---

# Nur permissive Lizenzen

**Randbedingung.** Alles, was die Factory nutzt oder weitergibt, steht unter einer permissiven Lizenz und ist kommerziell nutzbar. Andere sollen die Factory nutzen und als Release-Artefakt beziehen können. Sie selbst steht unter Apache-2.0 (`LICENSE`).

- Erlaubt sind unter anderem MIT, Apache-2.0, BSD, ISC und CC-BY-4.0. Die vollständige Liste steht in `scripts/check-licenses.ts`.
- Nicht erlaubt sind proprietäre Lizenzen und Copyleft, auch bei indirekten Abhängigkeiten.
- Ausnahme: Werkzeuge, die nur beim Bauen und Testen laufen und nicht ausgeliefert werden, dürfen unter MPL-2.0 stehen.
- Ausnahme: Die Laufzeit des Copilot SDK (`@microsoft/copilot-sdk-<Plattform>`) nennt im Paket MIT, enthält unter Windows aber Bestandteile unter den Microsoft Software License Terms. Release-Artefakte enthalten sie deshalb nicht. Jede Person bezieht sie bei der Einrichtung selbst über npm.
- Ausnahme: Die systems42-Methode unter `sys42/method/` steht unter CC BY-SA 4.0. Sie bleibt unverändert, behält ihre Lizenz und gehört nicht in Release-Artefakte. Die eigene Spezifikation unter `sys42/spec/` ist davon nicht betroffen.
- Release-Artefakte enthalten die Lizenztexte aller mitgelieferten Bestandteile.

**Herkunft.** Christian, 2027-01-01.

**Auswirkung.** Die CI prüft alle Abhängigkeiten aus `package-lock.json` und die Rust-Bausteine von `regorus.wasm` ([[DR-011-rego-regeln-mit-regorus-als-webassembly]]). Sie liest nur die Lizenzangabe des Pakets, nicht dessen Inhalt. Mitgelieferte Programme in einem Paket prüft vor einem Release die Person. Was nicht über npm kommt, prüft die Person vor der Aufnahme und trägt es in `NOTICE` ein. Die Bedingungen von Diensten wie GitHub Copilot sind keine Softwarelizenz und gelten zusätzlich.
