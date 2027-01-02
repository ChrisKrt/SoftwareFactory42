---
id: DT-008
type: domain-term
title: Akzeptanzkriterium
status: draft
created: 2026-12-31
updated: 2027-01-02
sources: ["[[SRC-001-software-factory-konzept]]"]
related: []
tags: [domain-term]
aliases: []
translations: {}
bounded-context:
agreed: false
stereotype:
---

# Akzeptanzkriterium

**Definition.** Eine überprüfbare Bedingung, die erwartetes Verhalten einer [[DT-007-user-story]] beschreibt.

Akzeptanzkriterien stehen nur in User Stories. Das neue Kriterium eines [[DT-011-bug|Bugs]] gehört zur verletzten Story. Qualitätsanforderungen (`QR-*`) haben stattdessen messbare Qualitätsszenarien.

Jedes Kriterium ist ein Gherkin-Szenario mit genau einem `When`, also einer Aktion. Ein `And` oder `But` direkt nach dem `When` zählt als weiteres `When`. Braucht es mehrere Aktionen, sind es mehrere Szenarien.

Jedes Kriterium ist vor dem ersten Produktcode einem ausführbaren automatisierten Test zuzuordnen.
