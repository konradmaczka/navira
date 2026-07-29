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
  console.log(`PBF file found: ${PBF_PATH}`);
} else {
  console.log(`PBF file missing at ${PBF_PATH}`);
  console.log('It will be downloaded automatically by the Docker container during import.\n');
}

console.log('Building osm-importer image...');
run('docker compose -f docker-compose.yml -f docker-compose.import.yml build osm-importer');

console.log('\nRunning Malopolska import...\n');
run('docker compose -f docker-compose.yml -f docker-compose.import.yml run --rm osm-importer');

console.log('\n=== Import finished! ===');
