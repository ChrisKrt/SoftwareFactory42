import { join } from 'node:path';
import { exec } from './exec.ts';

/** Lädt die Klasse direkt aus .NET: Cmdlets fehlen, wenn das Dashboard aus PowerShell 7 startet. */
const dpapi = (action: 'Protect' | 'Unprotect') => `$ErrorActionPreference='Stop'; [void][Reflection.Assembly]::LoadWithPartialName('System.Security'); $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${action}($b,$null,'CurrentUser')))`;

async function run(action: 'Protect' | 'Unprotect', input: string): Promise<string> {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Der Schlüssel geht über die Standardeingabe. In der Befehlszeile könnten ihn andere Prozesse lesen.
  const result = await exec(powershell, ['-NoProfile', '-NonInteractive', '-Command', dpapi(action)], { input });
  if (result.code !== 0 || !result.stdout.trim()) throw new Error('Windows konnte den Schlüssel nicht ver- oder entschlüsseln.');
  return result.stdout.trim();
}

/** Unter Windows verschlüsselt mit dem Konto der Person (DPAPI). Sonst schützen die Rechte der Datei. */
export async function protect(secret: string): Promise<string> {
  const text = Buffer.from(secret, 'utf8').toString('base64');
  return process.platform === 'win32' ? `dpapi:${await run('Protect', text)}` : `datei:${text}`;
}

export async function unprotect(stored: string): Promise<string> {
  const [kind, text = ''] = stored.split(':', 2);
  return Buffer.from(kind === 'dpapi' ? await run('Unprotect', text) : text, 'base64').toString('utf8');
}
