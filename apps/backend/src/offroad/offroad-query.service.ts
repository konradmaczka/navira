import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@navira/database';
import type {
  BboxQuery,
  GeoJsonLineString,
  RoadSegmentDto,
  RawRoadRow,
} from './offroad.types';

@Injectable()
export class OffroadQueryService {
  private readonly logger = new Logger(OffroadQueryService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getRoadsInBbox(bbox: BboxQuery): Promise<RoadSegmentDto[]> {
    const { minLon, minLat, maxLon, maxLat } = bbox;

    try {
      const raw: unknown = await this.prisma.$queryRaw<RawRoadRow[]>`
        SELECT
          id::text          AS id,
          highway,
          surface,
          tracktype,
          ST_AsGeoJSON(geom)::text AS geometry
        FROM offroad_roads
        WHERE geom && ST_MakeEnvelope(
          ${minLon}::float8,
          ${minLat}::float8,
          ${maxLon}::float8,
          ${maxLat}::float8,
          4326
        )
        LIMIT 10000
      `;
      const rows = raw as RawRoadRow[];

      return rows.map((row) => ({
        id: row.id,
        highway: row.highway,
        surface: row.surface,
        tracktype: row.tracktype,
        geometry: JSON.parse(row.geometry) as GeoJsonLineString,
      }));
    } catch (error) {
      if (this.isTableMissingError(error)) {
        this.logger.warn(
          'offroad_roads table does not exist yet - run pnpm osm:import first',
        );
        return [];
      }

      throw error;
    }
  }

  async hasData(): Promise<boolean> {
    try {
      const raw: unknown = await this.prisma.$queryRaw<[{ count: bigint }]>`
        SELECT COUNT(*)::bigint AS count FROM offroad_roads LIMIT 1
      `;
      const result = raw as [{ count: bigint }];
      return Number(result[0]?.count ?? 0) > 0;
    } catch {
      return false;
    }
  }

  private isTableMissingError(error: unknown): boolean {
    if (error instanceof Error) {
      return (
        error.message.includes('does not exist') ||
        error.message.includes('relation') ||
        error.message.includes('42P01')
      );
    }

    return false;
  }
}
