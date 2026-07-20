import { PrismaClient } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import fs from 'fs';
import path from 'path';

const prisma = new PrismaClient();
const SEED_DIR = path.resolve(__dirname, '../../../data/seed');
const BATCH_SIZE = 2000;

type CsvRow = Record<string, string>;

function readCsv(filename: string): CsvRow[] {
  const content = fs.readFileSync(path.join(SEED_DIR, filename), 'utf-8');
  return parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });
}

function str(value: string | undefined): string | null {
  return value ? value : null;
}

function int(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function dec(value: string | undefined): string | null {
  return value ? value : null;
}

async function batchCreateMany<T>(
  label: string,
  items: T[],
  insert: (batch: T[]) => Promise<{ count: number }>,
) {
  console.log(`Seeding ${label} (${items.length} rows)...`);
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    await insert(items.slice(i, i + BATCH_SIZE));
  }
}

async function main() {
  console.log('Clearing existing data...');
  await prisma.$executeRaw`
    TRUNCATE TABLE
      airport_comments,
      airport_frequencies,
      runways,
      navaids,
      airports,
      regions,
      countries
    RESTART IDENTITY CASCADE
  `;

  const countries = readCsv('countries.csv').map((row) => ({
    id: int(row.id)!,
    code: row.code,
    name: row.name,
    continent: row.continent,
    wikipediaLink: str(row.wikipedia_link),
    keywords: str(row.keywords),
  }));
  await batchCreateMany('countries', countries, (batch) =>
    prisma.country.createMany({ data: batch }),
  );

  const regions = readCsv('regions.csv').map((row) => ({
    id: int(row.id)!,
    code: row.code,
    localCode: str(row.local_code),
    name: row.name,
    continent: row.continent,
    isoCountry: row.iso_country,
    wikipediaLink: str(row.wikipedia_link),
    keywords: str(row.keywords),
  }));
  await batchCreateMany('regions', regions, (batch) =>
    prisma.region.createMany({ data: batch }),
  );

  const regionCodes = new Set(regions.map((r) => r.code));

  const airports = readCsv('airports.csv').map((row) => ({
    id: int(row.id)!,
    ident: row.ident,
    type: row.type,
    name: row.name,
    latitudeDeg: dec(row.latitude_deg),
    longitudeDeg: dec(row.longitude_deg),
    elevationFt: int(row.elevation_ft),
    continent: str(row.continent),
    isoCountry: row.iso_country,
    isoRegion:
      row.iso_region && regionCodes.has(row.iso_region) ? row.iso_region : null,
    municipality: str(row.municipality),
    scheduledService: row.scheduled_service,
    icaoCode: str(row.icao_code),
    iataCode: str(row.iata_code),
    gpsCode: str(row.gps_code),
    localCode: str(row.local_code),
    homeLink: str(row.home_link),
    wikipediaLink: str(row.wikipedia_link),
    keywords: str(row.keywords),
  }));
  await batchCreateMany('airports', airports, (batch) =>
    prisma.airport.createMany({ data: batch }),
  );

  const airportIdents = new Set(airports.map((a) => a.ident));

  const frequencies = readCsv('airport-frequencies.csv').map((row) => ({
    id: int(row.id)!,
    airportRef: int(row.airport_ref)!,
    airportIdent: row.airport_ident,
    type: row.type,
    description: str(row.description),
    frequencyMhz: dec(row.frequency_mhz),
  }));
  await batchCreateMany('airport-frequencies', frequencies, (batch) =>
    prisma.airportFrequency.createMany({ data: batch }),
  );

  const runways = readCsv('runways.csv').map((row) => ({
    id: int(row.id)!,
    airportRef: int(row.airport_ref)!,
    airportIdent: row.airport_ident,
    lengthFt: int(row.length_ft),
    widthFt: int(row.width_ft),
    surface: str(row.surface),
    lighted: int(row.lighted) ?? 0,
    closed: int(row.closed) ?? 0,
    leIdent: str(row.le_ident),
    leLatitudeDeg: dec(row.le_latitude_deg),
    leLongitudeDeg: dec(row.le_longitude_deg),
    leElevationFt: int(row.le_elevation_ft),
    leHeadingDegT: dec(row.le_heading_degT),
    leDisplacedThresholdFt: int(row.le_displaced_threshold_ft),
    heIdent: str(row.he_ident),
    heLatitudeDeg: dec(row.he_latitude_deg),
    heLongitudeDeg: dec(row.he_longitude_deg),
    heElevationFt: int(row.he_elevation_ft),
    heHeadingDegT: dec(row.he_heading_degT),
    heDisplacedThresholdFt: int(row.he_displaced_threshold_ft),
  }));
  await batchCreateMany('runways', runways, (batch) =>
    prisma.runway.createMany({ data: batch }),
  );

  const comments = readCsv('airport-comments.csv').map((row) => ({
    id: int(row.id)!,
    threadRef: int(row.threadRef),
    airportRef: int(row.airportRef)!,
    airportIdent: row.airportIdent,
    date: new Date(row.date),
    memberNickname: str(row.memberNickname),
    subject: str(row.subject),
    body: str(row.body),
  }));
  await batchCreateMany('airport-comments', comments, (batch) =>
    prisma.airportComment.createMany({ data: batch }),
  );

  const navaids = readCsv('navaids.csv').map((row) => ({
    id: int(row.id)!,
    filename: str(row.filename),
    ident: row.ident,
    name: row.name,
    type: row.type,
    frequencyKhz: int(row.frequency_khz),
    latitudeDeg: dec(row.latitude_deg),
    longitudeDeg: dec(row.longitude_deg),
    elevationFt: int(row.elevation_ft),
    isoCountry: str(row.iso_country),
    dmeFrequencyKhz: int(row.dme_frequency_khz),
    dmeChannel: str(row.dme_channel),
    dmeLatitudeDeg: dec(row.dme_latitude_deg),
    dmeLongitudeDeg: dec(row.dme_longitude_deg),
    dmeElevationFt: int(row.dme_elevation_ft),
    slavedVariationDeg: dec(row.slaved_variation_deg),
    magneticVariationDeg: dec(row.magnetic_variation_deg),
    usageType: str(row.usageType),
    power: str(row.power),
    associatedAirport:
      row.associated_airport && airportIdents.has(row.associated_airport)
        ? row.associated_airport
        : null,
  }));
  await batchCreateMany('navaids', navaids, (batch) =>
    prisma.navaid.createMany({ data: batch }),
  );

  console.log('Seed completed.');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
