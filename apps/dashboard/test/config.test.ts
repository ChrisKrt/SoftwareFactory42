import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { loadConfig } from '../server/config.ts';

const repository = join(import.meta.dirname, '../../..');
const source = join(repository, 'factory', 'factory.config.json');
let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), 'factory-config-')); });
afterAll(() => rm(root, { recursive: true, force: true }));

test('liest die Konfiguration nur aus dem Ordner factory/ und nennt ihn, wenn sie fehlt', async () => {
  await expect(loadConfig(root)).rejects.toThrow('factory/factory.config.json');
  await copyFile(source, join(root, 'factory.config.json'));
  await expect(loadConfig(root)).rejects.toThrow('factory/factory.config.json');
  await mkdir(join(root, 'factory'));
  await copyFile(source, join(root, 'factory', 'factory.config.json'));
  expect(await loadConfig(root)).toEqual(await loadConfig(repository));
});
