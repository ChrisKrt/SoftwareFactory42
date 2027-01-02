import { readFileSync } from 'node:fs';
import { crates, type CargoMetadata } from './crates.ts';

/** Prüft die Lizenzen aller Abhängigkeiten, auch der indirekten (CON-005). Aufruf: check-licenses.ts [package-lock.json | Ausgabe von cargo metadata] */
const PERMISSIVE = new Set(['0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'BlueOak-1.0.0', 'CC-BY-4.0', 'CC0-1.0', 'ISC', 'MIT', 'Python-2.0', 'Unicode-3.0', 'Unlicense', 'Zlib']);
/** Nur für Werkzeuge zum Bauen und Testen, die niemand mit der Factory ausliefert. */
const TOOLS_ONLY = new Set(['MPL-2.0']);

interface Package {
  version?: string;
  license?: string;
  dev?: boolean;
  link?: boolean;
}

/** Bei „A OR B“ genügt eine erlaubte Lizenz, bei „A AND B“ müssen alle erlaubt sein. Gemischtes geht nur als „(A OR B) AND C“. */
function allowed(license: string, dev: boolean): boolean {
  const ok = (id: string) => PERMISSIVE.has(id) || (dev && TOOLS_ONLY.has(id));
  const parts = (/^\(([^()]+)\)$/.exec(license)?.[1] ?? license).split(' AND ');
  return parts.every((part) => {
    const group = /^\(([^()]+)\)$/.exec(part)?.[1] ?? part;
    if (group === part && parts.length > 1 && part.includes(' OR ')) return false;
    return group.split(' OR ').some(ok);
  });
}

const file = JSON.parse(readFileSync(process.argv[2] ?? 'package-lock.json', 'utf8')) as { packages: Record<string, Package> } | CargoMetadata;
const foreign: [string, Package][] = 'resolve' in file
  ? crates(file).map(({ name, version, license, shipped }) => [name, { version, ...(license ? { license } : {}), dev: !shipped }])
  : Object.entries(file.packages).filter(([path, entry]) => path.includes('node_modules/') && !entry.link).map(([path, entry]) => [path.slice(path.lastIndexOf('node_modules/') + 13), entry]);
const problems = foreign.filter(([, { license, dev }]) => !license || !allowed(license, dev === true));

for (const [path, { version, license }] of problems) console.log(`✗ ${path}@${version}: ${license ?? 'keine Lizenz angegeben'}`);
if (foreign.length === 0) throw new Error('Keine Abhängigkeiten gefunden.');
if (problems.length) {
  console.log('Erlaubt sind nur permissive Lizenzen, die kommerzielle Nutzung zulassen (CON-005).');
  process.exitCode = 1;
} else console.log(`✓ ${foreign.length} Abhängigkeiten, alle mit erlaubter Lizenz.`);
