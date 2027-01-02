import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crates, type CargoMetadata } from './crates.ts';

/** Sammelt die Lizenztexte aller Rust-Bausteine, die in regorus.wasm stecken. Aufruf: crate-licenses.ts <cargo metadata> */
const shipped = crates(JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as CargoMetadata).filter((entry) => entry.shipped);
const texts = new Map<string, string[]>();
const missing: string[] = [];
for (const { name, version, license, manifest_path } of shipped) {
  const folder = dirname(manifest_path);
  const files = readdirSync(folder).filter((file) => /^(licen[sc]e|copying|notice|unlicense)/i.test(file)).sort();
  if (!files.length) missing.push(`${name} ${version}`);
  // Viele Bausteine teilen denselben Text, der steht nur einmal da.
  for (const file of files) {
    const text = readFileSync(join(folder, file), 'utf8').replaceAll('\r\n', '\n').trim();
    texts.set(text, [...(texts.get(text) ?? []), `${name} ${version} (${license}), ${file}`]);
  }
}
const line = '='.repeat(78);
console.log('regorus.wasm contains the following Rust libraries. It also contains parts of the\nRust standard library, Copyright (c) The Rust Project Contributors, MIT OR Apache-2.0\n(https://github.com/rust-lang/rust/blob/main/COPYRIGHT).');
if (missing.length) console.log(`\nPublished without a license file, the license is the one named by the package:\n${shipped.filter(({ name, version }) => missing.includes(`${name} ${version}`)).map(({ name, version, license }) => `- ${name} ${version}: ${license}`).join('\n')}`);
for (const [text, users] of texts) console.log(`\n${line}\n${users.join('\n')}\n${line}\n\n${text}`);
