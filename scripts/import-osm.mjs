#!/usr/bin/env node
// Orchestration script for OSM offroad data import.
// Builds the importer image and runs it against the running postgres container.
//
// Prerequisites:
//   - Docker must be running
//   - docker compose up postgres must be running first
//
// Usage:
//   node scripts/import-osm.mjs

import { execSync } from 'child_process';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PBF_PATH = join(ROOT, 'data', 'osm', 'malopolskie-260728.osm.pbf');

function run(cmd, opts = {}) {
  console.log(`\n>>> ${cmd}\n`);
  execSync(cmd, { stdio: 'inherit', cwd: ROOT, ...opts });
}

console.log('=== Navira OSM Offroad Import ===\n');

if (existsSync(PBF_PATH)) {
  console.log(`Plik PBF znaleziony: ${PBF_PATH}`);
} else {
  console.log(`Plik PBF nie istnieje w ${PBF_PATH}`);
  console.log('Zostanie pobrany automatycznie przez kontener Docker podczas importu.\n');
}

console.log('Budowanie obrazu osm-importer...');
run('docker compose -f docker-compose.yml -f docker-compose.import.yml build osm-importer');

console.log('\nUruchamianie importu Małopolski...\n');
run('docker compose -f docker-compose.yml -f docker-compose.import.yml run --rm osm-importer');

console.log('\n=== Import zakończony! ===');
