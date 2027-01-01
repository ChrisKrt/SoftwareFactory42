---
id: BB-003
type: building-block
title: Lokale Agentenruntime
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: ["[[SRC-001-software-factory-konzept]]"]
related: ["[[ISS-005-machbarkeit-der-lokalen-runtime]]"]
tags: [building-block]
parent:
drivers: ["[[QR-001-sicherheit-und-rechte]]"]
decisions: []
uses: ["[[EIF-002-copilot-sdk]]", "[[EIF-001-github]]"]
location:
state: target
superseded-by:
---

# Lokale Agentenruntime

> follows [[arc42]] (section 5, black box)

## Purpose / Responsibility

Führt auf dem Arbeitsplatz Planung, Implementierung und Reviews über das Copilot SDK im Hintergrund aus, mit eigenem Worktree je Feature.

## Interfaces

Sie erhält denselben Auftrag wie der Cloud-Weg und nutzt nur Werkzeuge, Skills und MCP-Server, die das Repository vorgibt. Nach erfolgreicher Review-Schleife erstellt sie den PR.

## Quality / Performance

Sandbox (`permissions.sandbox`) und durch die Person bestätigte Shell-Befehle. Die Sandbox ist keine VM und kein Container.

## Open issues

Die Machbarkeit ist ungeprüft: [[ISS-005-machbarkeit-der-lokalen-runtime]].
