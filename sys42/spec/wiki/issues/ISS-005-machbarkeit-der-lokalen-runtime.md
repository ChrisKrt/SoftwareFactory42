---
id: ISS-005
type: issue
title: Machbarkeit der lokalen Runtime
status: open
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]", "[[SRC-002-auftrag-zur-agentenruntime]]"]
related: ["[[BB-003-lokale-agentenruntime]]", "[[FR-003-feature-delegieren]]", "[[QR-001-sicherheit-und-rechte]]", "[[DR-003-zwei-agenten-sdks-hinter-eigener-schnittstelle]]"]
tags: [issue]
severity: major
kind: question
category: architecture
raised-by: agent
owner:
resolved: null
---

# Machbarkeit der lokalen Runtime

**Offen.** Lassen sich Rechte pro Phase, Sandbox, bestätigte Shell-Befehle und die Beschränkung auf Repository-Vorgaben durchsetzen, und zwar mit dem Copilot SDK unter nativem Windows und mit dem Claude Agent SDK in WSL2? Läuft damit der Ablauf mit Planreview und zwölf Reviews?

**Betrifft.** [[BB-003-lokale-agentenruntime]], [[FR-003-feature-delegieren]], [[QR-001-sicherheit-und-rechte]].

**Vorgehen.** Bleibende automatisierte Tests in [[BB-003-lokale-agentenruntime]], vor dem ersten Feature-Lauf und je Anbindung getrennt bewertet. Besteht eine Anbindung nicht, bleibt sie gesperrt. Besteht keine, ist das erste Inkrement blockiert.

**Ergebnis.** Offen. Zwischenstand: Windows Server 2025 in der CI unterstützt die Sandbox des Copilot SDK nicht. Der Nachweis unter Windows braucht deshalb einen Arbeitsplatz mit aktuellem Windows 11 ([[EIF-002-copilot-sdk]]) und steht noch aus.
