import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@navira/database';
import type {
  RouteQuery,
  RouteDto,
  GeoJsonFeatureCollection,
  GeoJsonLineString,
  RawRouteRow,
  RawVertexRow,
} from './offroad.types';

const ROUTING_BBOX_BUFFER_DEG = 2.5;
const WALK_SPEED_KMH = 20;
const SNAP_RADIUS_M = 2500;

@Injectable()
export class OffroadRoutingService {
  private readonly logger = new Logger(OffroadRoutingService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findRoute(query: RouteQuery): Promise<RouteDto | null> {
    const { start, end } = query;

    this.logger.log(
      `Routing: [${start.lat},${start.lon}] → [${end.lat},${end.lon}]`,
    );

    const startVertex = await this.findNearestVertex(start.lon, start.lat);
    const endVertex = await this.findNearestVertex(end.lon, end.lat);

    if (!startVertex || !endVertex) {
      this.logger.warn(
        'Could not find nearest vertices - offroad network may be empty',
      );
      return null;
    }

    const buffer = Math.max(
      ROUTING_BBOX_BUFFER_DEG,
      Math.abs(end.lat - start.lat) * 0.3,
      Math.abs(end.lon - start.lon) * 0.3,
    );

    const bboxSql = this.buildBboxSql(start, end, buffer);

    const edgesSql =
      `SELECT id::bigint AS id, source::bigint AS source, target::bigint AS target, ` +
      `cost::float8 AS cost, reverse_cost::float8 AS reverse_cost, ` +
      `ST_X(ST_StartPoint(geom))::float8 AS x1, ST_Y(ST_StartPoint(geom))::float8 AS y1, ` +
      `ST_X(ST_EndPoint(geom))::float8 AS x2, ST_Y(ST_EndPoint(geom))::float8 AS y2 ` +
      `FROM offroad_roads_noded WHERE cost IS NOT NULL AND geom && ${bboxSql}`;

    try {
      const rows = await this.prisma.$queryRawUnsafe<RawRouteRow[]>(
        `SELECT
          r.seq::int                    AS seq,
          r.edge::text                  AS edge,
          r.cost::float8                AS cost,
          ST_Length(o.geom::geography)::float8 AS length_m,
          ST_AsGeoJSON(o.geom)::text    AS geometry,
          o.highway,
          o.surface,
          o.tracktype
        FROM pgr_astar(
          $1,
          $2::bigint,
          $3::bigint,
          directed := true,
          heuristic := 5
        ) r
        JOIN offroad_roads_noded o ON r.edge = o.id
        WHERE r.edge >= 0
        ORDER BY r.seq`,
        edgesSql,
        startVertex,
        endVertex,
      );

      if (rows.length === 0) {
        return null;
      }

      return this.buildRouteDto(rows);
    } catch (error) {
      this.logger.error(
        `Routing error: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private async findNearestVertex(
    lon: number,
    lat: number,
  ): Promise<bigint | null> {
    try {
      const rows = await this.prisma.$queryRaw<RawVertexRow[]>`
        SELECT v.id::bigint AS id
        FROM offroad_roads_noded_vertices_pgr v
        WHERE ST_DWithin(
          v.the_geom::geography,
          ST_SetSRID(ST_Point(${lon}::float8, ${lat}::float8), 4326)::geography,
          ${SNAP_RADIUS_M}::float8
        )
        ORDER BY
          v.the_geom <-> ST_SetSRID(ST_Point(${lon}::float8, ${lat}::float8), 4326),
          (
            SELECT COUNT(*)::int
            FROM offroad_roads_noded e
            WHERE e.source = v.id OR e.target = v.id
          ) DESC
        LIMIT 1
      `;

      return rows[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  private buildBboxSql(
    start: { lat: number; lon: number },
    end: { lat: number; lon: number },
    buffer: number,
  ): string {
    const minLon = Math.min(start.lon, end.lon) - buffer;
    const minLat = Math.min(start.lat, end.lat) - buffer;
    const maxLon = Math.max(start.lon, end.lon) + buffer;
    const maxLat = Math.max(start.lat, end.lat) + buffer;

    return `ST_MakeEnvelope(${minLon}, ${minLat}, ${maxLon}, ${maxLat}, 4326)`;
  }

  private buildRouteDto(rows: RawRouteRow[]): RouteDto {
    const features = rows.map((row) => ({
      type: 'Feature' as const,
      properties: {
        highway: row.highway,
        surface: row.surface,
        tracktype: row.tracktype,
        lengthM: Number(row.length_m),
        cost: row.cost,
      },
      geometry: JSON.parse(row.geometry) as GeoJsonLineString,
    }));

    const route: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features,
    };

    const distanceMeters = rows.reduce(
      (sum, row) => sum + Number(row.length_m),
      0,
    );
    const distanceKm = distanceMeters / 1000;
    const durationEstimateMin = Math.round((distanceKm / WALK_SPEED_KMH) * 60);

    return {
      route,
      distanceKm: Math.round(distanceKm * 10) / 10,
      durationEstimateMin,
      segmentCount: rows.length,
      surfaceBreakdown: this.buildSurfaceBreakdown(rows, distanceMeters),
    };
  }

  private buildSurfaceBreakdown(
    rows: RawRouteRow[],
    totalMeters: number,
  ): RouteDto['surfaceBreakdown'] {
    if (totalMeters <= 0) return [];

    const byLabel = new Map<string, number>();

    for (const row of rows) {
      const label = classifySurface(row.highway, row.surface);
      byLabel.set(label, (byLabel.get(label) ?? 0) + Number(row.length_m));
    }

    return [...byLabel.entries()]
      .map(([label, meters]) => ({
        label,
        distanceKm: Math.round((meters / 1000) * 10) / 10,
        percent: Math.round((meters / totalMeters) * 1000) / 10,
      }))
      .sort((a, b) => b.percent - a.percent);
  }
}

function classifySurface(
  highway: string | null,
  surface: string | null,
): string {
  const sf = surface?.toLowerCase() ?? null;
  const hw = highway?.toLowerCase() ?? null;

  if (sf) {
    if (
      [
        'asphalt',
        'concrete',
        'paving_stones',
        'sett',
        'cobblestone',
        'chipseal',
      ].includes(sf)
    ) {
      return 'asfalt';
    }
    if (['gravel', 'fine_gravel', 'compacted', 'pebblestone'].includes(sf)) {
      return 'szuter';
    }
    if (['dirt', 'ground', 'earth', 'unpaved'].includes(sf)) {
      return 'grunt';
    }
    if (sf === 'sand') return 'piasek';
    if (sf === 'grass' || sf === 'grass_paver') return 'trawa';
    if (sf === 'mud') return 'błoto';
    if (sf === 'rock') return 'skała';
  }

  if (hw === 'track') return 'szuter';
  if (hw === 'path' || hw === 'bridleway' || hw === 'footway') return 'ścieżka';
  if (
    hw &&
    [
      'residential',
      'tertiary',
      'secondary',
      'unclassified',
      'living_street',
      'service',
    ].includes(hw)
  ) {
    return 'asfalt';
  }

  return 'inne';
}
