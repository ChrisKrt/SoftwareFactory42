---
id: QR-003
type: quality-requirement
title: Aktuelle Abhängigkeiten
status: draft
created: 2027-01-02
updated: 2027-01-02
sources: []
related: ["[[CON-004-commits-auf-main]]", "[[CON-005-nur-permissive-lizenzen]]"]
tags: [quality-requirement]
dimensions: [secure, maintainable, flexible]
priority: should
testable: true
---

# Aktuelle Abhängigkeiten

**Ziel.** Bekannte Lücken werden schnell geschlossen, Updates bleiben kleine Schritte, und neue Versionen von Node und den Werkzeugen bleiben nutzbar.

**Scenario (Q42 quality scenario).** Neue Version einer Abhängigkeit

> follows [[Q42]]

- **Source.** Herausgeber einer Abhängigkeit
- **Stimulus.** veröffentlicht eine neue Version
- **Environment.** laufende Entwicklung
- **Response.** Ein geprüfter Update-PR liegt vor und wird gemergt oder begründet zurückgestellt.
- **Measure.** Der PR liegt innerhalb von 24 Stunden vor. Er ist nach 7 Tagen gemergt oder zurückgestellt, bei einer Sicherheitslücke nach 2 Tagen.

**Gilt für.** Die Abhängigkeiten aus npm und Cargo, die GitHub Actions und die Rust-Werkzeugkette.

**Spannungen.** [[CON-002-geschutzte-integration]]: Gemergt wird von Hand, die Fristen hängen an der Person.

**Herkunft.** Entschieden von Christian am 2027-01-02.
