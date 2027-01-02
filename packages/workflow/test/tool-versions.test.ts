import { describe, expect, test } from 'vitest';
import { toolState } from '../src/tool-versions.ts';

const releases = [{ version: '22.9.0' }, { version: '22.20.0' }, { version: '22.21.0', security: true }, { version: '22.100.0' }, { version: '24.1.0' }, { version: '25.0.0-rc.1' }];

describe('Stand der Build-Werkzeuge', () => {
  test('aktuell in der Hauptversion, die höhere wird genannt', () => {
    expect(toolState('22.100.0', releases)).toEqual({ update: null, security: false, major: '24.1.0' });
  });

  test('veraltet samt Sicherheitsupdate, verglichen nach Zahlen', () => {
    expect(toolState('22.20.0', releases)).toMatchObject({ update: '22.100.0', security: true });
    expect(toolState('22.21.0', releases)).toMatchObject({ update: '22.100.0', security: false });
  });

  test('ungenaue oder unbekannte Version ist ein Fehler', () => {
    expect(() => toolState('22', releases)).toThrow('Keine genaue Version');
    expect(() => toolState('22.1.0', releases)).toThrow('nicht veröffentlicht');
  });
});
