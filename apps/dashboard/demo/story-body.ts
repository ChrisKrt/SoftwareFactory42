export function storyBody(story: string, scenarios: string): string {
  return `### Persona / Rolle

Entwickelnde Person

### User Story

${story}

### Verknüpfte Anforderungen der Spezifikation

- FR-001

### Akzeptanzkriterien (Gherkin)

${scenarios}

### Abuse Story 1

Als Angreifer möchte ich die Oberfläche mit einem präparierten Suchtext blockieren.

### Abuse Story 2

Als Angreifer möchte ich über den Suchtext Skripte in die Oberfläche einschleusen.

### Threat Model

Akteure: angemeldete Person. Schutzgut: Verfügbarkeit der Oberfläche. Maßnahme: Suchtext nie ausführen.
`;
}
