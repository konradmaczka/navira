import { Prisma, PrismaClient } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import zlib from 'zlib';

const prisma = new PrismaClient();
const SEED_DIR = path.resolve(__dirname, '../../../data/seed');
const BDL_SEED_DIR = path.join(SEED_DIR, 'bdl');
const BATCH_SIZE = 2000;
const BDL_BATCH_SIZE = 50;

type CsvRow = Record<string, string>;

type GeoJsonGeometry = {
  type: string;
  coordinates: unknown;
};

type GeoJsonFeature<T> = {
  type: 'Feature';
  properties: T;
  geometry: GeoJsonGeometry;
};

type GeoJsonFeatureCollection<T> = {
  type: 'FeatureCollection';
  features: GeoJsonFeature<T>[];
};

function readCsv(filename: string): CsvRow[] {
  const content = fs.readFileSync(path.join(SEED_DIR, filename), 'utf-8');
  return parse(content, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });
}

function readGeoJson<T>(filename: string): GeoJsonFeatureCollection<T> {
  const filePath = path.join(BDL_SEED_DIR, filename);
  const raw = filename.endsWith('.gz')
    ? zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf-8')
    : fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as GeoJsonFeatureCollection<T>;
}

async function* readNdjsonGz<T>(
  filename: string,
): AsyncGenerator<GeoJsonFeature<T>> {
  const filePath = path.join(BDL_SEED_DIR, filename);
  const input = fs.createReadStream(filePath).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    yield JSON.parse(trimmed) as GeoJsonFeature<T>;
  }
}

function listBdlShards(prefix: string): string[] {
  if (!fs.existsSync(BDL_SEED_DIR)) return [];
  return fs
    .readdirSync(BDL_SEED_DIR)
    .filter((name) => new RegExp(`^${prefix}-\\d{3}\\.ndjson\\.gz$`).test(name))
    .sort();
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

async function seedBdlGeomBatch(
  label: string,
  count: number,
  insertBatch: (offset: number, limit: number) => Promise<void>,
) {
  console.log(`Seeding ${label} (${count} rows)...`);
  for (let i = 0; i < count; i += BDL_BATCH_SIZE) {
    await insertBatch(i, Math.min(BDL_BATCH_SIZE, count - i));
    if ((i + BDL_BATCH_SIZE) % 500 === 0 || i + BDL_BATCH_SIZE >= count) {
      console.log(`  ${label}: ${Math.min(i + BDL_BATCH_SIZE, count)}/${count}`);
    }
  }
}

async function seedBdlNdjson<T>(
  label: string,
  prefix: string,
  insertBatch: (batch: GeoJsonFeature<T>[]) => Promise<void>,
) {
  const shards = listBdlShards(prefix);
  if (!shards.length) {
    console.log(`Missing ${prefix}-*.ndjson.gz — skipping ${label}.`);
    return;
  }

  console.log(`Seeding ${label} from ${shards.length} shard(s)...`);
  let batch: GeoJsonFeature<T>[] = [];
  let total = 0;

  for (const shard of shards) {
    for await (const feature of readNdjsonGz<T>(shard)) {
      batch.push(feature);
      if (batch.length >= BDL_BATCH_SIZE) {
        await insertBatch(batch);
        total += batch.length;
        batch = [];
        if (total % 5000 === 0) console.log(`  ${label}: ${total}`);
      }
    }
  }

  if (batch.length) {
    await insertBatch(batch);
    total += batch.length;
  }
  console.log(`  ${label}: done (${total})`);
}

async function seedBdl() {
  if (!fs.existsSync(BDL_SEED_DIR)) {
    console.log('No data/seed/bdl — skipping BDL seed.');
    return;
  }

  await prisma.$executeRaw`
    TRUNCATE TABLE
      bdl_subareas,
      bdl_compartments,
      bdl_forest_ranges,
      bdl_inspectorates
    RESTART IDENTITY CASCADE
  `;

  type InspectorateProps = {
    id: number;
    reg_cd: string;
    ins_cd: string;
    reg_name: string;
    ins_name: string;
    a_year: number;
  };

  const inspectorates = readGeoJson<InspectorateProps>('inspectorates.geojson.gz');
  await seedBdlGeomBatch('bdl_inspectorates', inspectorates.features.length, async (offset, limit) => {
    const batch = inspectorates.features.slice(offset, offset + limit);
    await prisma.$executeRaw`
      INSERT INTO bdl_inspectorates (id, reg_cd, ins_cd, reg_name, ins_name, a_year, geom)
      VALUES ${Prisma.join(
        batch.map((feature) => {
          const p = feature.properties;
          const geomJson = JSON.stringify(feature.geometry);
          return Prisma.sql`(
            ${p.id}, ${p.reg_cd}, ${p.ins_cd}, ${p.reg_name}, ${p.ins_name}, ${p.a_year},
            ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geomJson}), 4326))
          )`;
        }),
      )}
    `;
  });

  type ForestRangeProps = {
    id: number;
    inspectorate_id: number;
    name: string | null;
    adr_for: string | null;
    a_year: number;
  };

  await seedBdlNdjson<ForestRangeProps>('bdl_forest_ranges', 'forest_ranges', async (batch) => {
    await prisma.$executeRaw`
      INSERT INTO bdl_forest_ranges (id, inspectorate_id, name, adr_for, a_year, geom)
      VALUES ${Prisma.join(
        batch.map((feature) => {
          const p = feature.properties;
          const geomJson = JSON.stringify(feature.geometry);
          return Prisma.sql`(
            ${p.id}, ${p.inspectorate_id}, ${p.name}, ${p.adr_for}, ${p.a_year},
            ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geomJson}), 4326))
          )`;
        }),
      )}
    `;
  });

  type CompartmentProps = {
    id: number;
    inspectorate_id: number;
    adr_for: string | null;
    a_year: number;
  };

  await seedBdlNdjson<CompartmentProps>('bdl_compartments', 'compartments', async (batch) => {
    await prisma.$executeRaw`
      INSERT INTO bdl_compartments (id, inspectorate_id, adr_for, a_year, geom)
      VALUES ${Prisma.join(
        batch.map((feature) => {
          const p = feature.properties;
          const geomJson = JSON.stringify(feature.geometry);
          return Prisma.sql`(
            ${p.id}, ${p.inspectorate_id}, ${p.adr_for}, ${p.a_year},
            ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geomJson}), 4326))
          )`;
        }),
      )}
    `;
  });

  type SubareaProps = {
    id: number;
    inspectorate_id: number;
    adr_for: string | null;
    area_type: string | null;
    site_type: string | null;
    silviculture: string | null;
    forest_func: string | null;
    stand_struct: string | null;
    rotation_age: number | null;
    area_ha: number | null;
    prot_category: string | null;
    species_cd: string | null;
    part_cd: string | null;
    species_age: number | null;
    a_year: number;
  };

  await seedBdlNdjson<SubareaProps>('bdl_subareas', 'subareas', async (batch) => {
    await prisma.$executeRaw`
      INSERT INTO bdl_subareas (
        id, inspectorate_id, adr_for, area_type, site_type, silviculture,
        forest_func, stand_struct, rotation_age, area_ha, prot_category,
        species_cd, part_cd, species_age, a_year, geom
      )
      VALUES ${Prisma.join(
        batch.map((feature) => {
          const p = feature.properties;
          const geomJson = JSON.stringify(feature.geometry);
          return Prisma.sql`(
            ${p.id}, ${p.inspectorate_id}, ${p.adr_for}, ${p.area_type}, ${p.site_type},
            ${p.silviculture}, ${p.forest_func}, ${p.stand_struct}, ${p.rotation_age},
            ${p.area_ha}, ${p.prot_category}, ${p.species_cd}, ${p.part_cd},
            ${p.species_age}, ${p.a_year},
            ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geomJson}), 4326))
          )`;
        }),
      )}
    `;
  });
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

  await seedBdl();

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
