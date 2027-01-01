---
id: ISS-001
type: issue
title: Machbarkeit der GitHub Runtime
status: open
created: 2026-12-31
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [issue]
severity: major
kind: question
category:
raised-by:
owner:
resolved: null
---

# Machbarkeit der GitHub Runtime

**Offen.** Unterstützt die GitHub-gehostete Runtime den gesamten gewünschten Ablauf einschließlich Kontext, Feature-Branch, separatem Planreview, zwölf read-only Reviews vor PR und minimalen Rechten pro Phase?

**Betrifft.** [[FR-003-feature-delegieren]], [[BB-002-github-gehostete-agentenruntime]], [[QR-001-sicherheit-und-rechte]].

**Kontext.** [[SRC-001-software-factory-konzept]] fordert einen technischen Nachweis einschließlich fehlender Issue-/Project-Schreibrechte, nachvollziehbarer auslösender Person und PR erst nach Reviews.

**Vorgehen.** Spike gegen die tatsächlich gewählte GitHub-Konfiguration durchführen. Fehlt ein Muss-Kriterium, ist die Cloud-Delegation blockiert (der lokale Weg kommt zuerst, siehe [[SOL-001-lokale-oberflache-und-remote-ausfuhrung]]); kein stiller Wechsel der Runtime und keine Rechteausweitung.

**Ergebnis.** Offen.
