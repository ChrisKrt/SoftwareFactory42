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

**Ergebnis.** Offen. Zwischenstand aus den [CI-Tests](https://github.com/ChrisKrt/SoftwareFactory42/pull/4) mit den echten SDKs und einem lokalen Modellersatz. Geprüft sind Rechte pro Phase, Shell-Bestätigung und Zugriffe außerhalb des Worktrees, auf Umgebung und Netz:

| Umgebung | Copilot SDK 2.0.16 | Claude Agent SDK 0.3.358 |
| --- | --- | --- |
| Ubuntu 24.04 | bestanden | bestanden |
| Windows 11 ARM64 | bestanden | Implementierung verweigert, keine Sandbox |
| Windows Server 2025 | Implementierung verweigert, keine Sandbox | Implementierung verweigert, keine Sandbox |

Es fehlen Nachweise für Windows 11 auf x64, WSL2, Läufe mit echtem Claude-Modell und den Ablauf mit Planreview und zwölf Reviews.
