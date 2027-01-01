---
id: EIF-004
type: external-interface
title: Eigene Modellanbieter
status: draft
created: 2027-01-01
updated: 2027-01-01
sources: []
related: ["[[EIF-002-copilot-sdk]]", "[[BB-003-lokale-agentenruntime]]", "[[QR-001-sicherheit-und-rechte]]"]
tags: [external-interface]
partner: OpenAI, Anthropic, Google, Azure OpenAI, Ollama und Anbieter mit OpenAI-Schnittstelle
tier:
short-title:
flows:
  - data: Aufgabe, benötigter Kontext und Schlüssel der Person
    direction: outbound
    format: API des Anbieters über das Copilot SDK
  - data: KI-Antworten und Werkzeuganfragen
    direction: inbound
    format: API des Anbieters über das Copilot SDK
  - data: Liste der Modelle
    direction: inbound
    format: JSON
---

# Eigene Modellanbieter

**Zweck.** Die Person nutzt Modelle mit eigenem Schlüssel (BYOK) oder auf dem eigenen Rechner, unabhängig vom Copilot-Abo.

**Datenflüsse.** Das Copilot SDK spricht den Anbieter direkt an. Prompts und gelesene Inhalte gehen an ihn und nicht an GitHub Copilot, er rechnet den Verbrauch ab.

**Vorgaben.**

- Anbieter und Schlüssel gehören der Person. Sie liegen nur auf ihrem Rechner, nie im Repository. Unter Windows ist der Schlüssel mit dem Konto der Person verschlüsselt, sonst schützen ihn die Rechte der Datei.
- Das Dashboard gibt einen gespeicherten Schlüssel nie an die Oberfläche zurück. Shell-Befehle der Agenten erhalten ihn nicht.
- Ein gespeicherter Schlüssel geht nur an die Adresse, für die er eingegeben wurde. Eine neue Adresse verlangt ihn erneut.
- Verbindungen nutzen HTTPS. HTTP ist nur zum eigenen Rechner erlaubt.
- Rechte, Sandbox und Shell-Bestätigung gelten wie bei jedem anderen Modell ([[QR-001-sicherheit-und-rechte]]).
