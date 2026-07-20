import { Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@urloper/database';
import { RedisService } from '../redis/redis.service';

export type FindAirportsQuery = {
  query?: string;
  country?: string;
  iataOnly?: boolean;
  scheduledOnly?: boolean;
  bounds?: string;
  type?: string;
  limit?: number;
};

type AirportResult = {
  id: number;
  ident: string;
  name: string;
  latitudeDeg: string | null;
  longitudeDeg: string | null;
  iataCode: string | null;
  type: string;
  municipality: string | null;
  isoCountry: string;
};

export type { AirportResult };

@Injectable()
export class AirportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async findAll(query: FindAirportsQuery = {}): Promise<AirportResult[]> {
    const cacheKey = this.buildCacheKey(query);
    const cached = await this.redis.get<AirportResult[]>(cacheKey);

    if (cached) {
      return cached;
    }

    const where = this.buildWhere(query);
    const airports = await this.prisma.airport.findMany({
      where,
      select: {
        id: true,
        ident: true,
        name: true,
        latitudeDeg: true,
        longitudeDeg: true,
        iataCode: true,
        type: true,
        municipality: true,
        isoCountry: true,
      },
      orderBy: { name: 'asc' },
      take: query.limit ?? undefined,
    });

    const result = airports.map((airport) => ({
      id: airport.id,
      ident: airport.ident,
      name: airport.name,
      latitudeDeg: airport.latitudeDeg?.toString() ?? null,
      longitudeDeg: airport.longitudeDeg?.toString() ?? null,
      iataCode: airport.iataCode,
      type: airport.type,
      municipality: airport.municipality,
      isoCountry: airport.isoCountry,
    }));

    await this.redis.set(cacheKey, result);

    return result;
  }

  async findByIataCode(iataCode: string): Promise<AirportResult | null> {
    const iata = iataCode.toUpperCase();
    const cacheKey = `airport:iata:${iata}`;
    const cached = await this.redis.get<AirportResult>(cacheKey);

    if (cached) {
      return cached;
    }

    const airport = await this.prisma.airport.findFirst({
      where: { iataCode: iata },
      select: {
        id: true,
        ident: true,
        name: true,
        latitudeDeg: true,
        longitudeDeg: true,
        iataCode: true,
        type: true,
        municipality: true,
        isoCountry: true,
      },
    });

    if (!airport) {
      return null;
    }

    const result: AirportResult = {
      id: airport.id,
      ident: airport.ident,
      name: airport.name,
      latitudeDeg: airport.latitudeDeg?.toString() ?? null,
      longitudeDeg: airport.longitudeDeg?.toString() ?? null,
      iataCode: airport.iataCode,
      type: airport.type,
      municipality: airport.municipality,
      isoCountry: airport.isoCountry,
    };

    await this.redis.set(cacheKey, result);

    return result;
  }

  async getIataCodesInCountries(countryCodes: string[]): Promise<Set<string>> {
    const normalizedCodes = [
      ...new Set(countryCodes.map((code) => code.toUpperCase())),
    ];

    if (normalizedCodes.length === 0) {
      return new Set();
    }

    const airports = await this.prisma.airport.findMany({
      where: {
        isoCountry: { in: normalizedCodes },
        iataCode: { not: null },
      },
      select: { iataCode: true },
    });

    return new Set(airports.map((airport) => airport.iataCode!.toUpperCase()));
  }

  private buildCacheKey(query: FindAirportsQuery): string {
    const parts = [
      query.query ?? '',
      query.country ?? '',
      query.iataOnly ? '1' : '0',
      query.scheduledOnly ? '1' : '0',
      query.bounds ?? '',
      query.type ?? '',
      String(query.limit ?? ''),
    ];

    return `airports:${parts.join(':')}`;
  }

  private buildWhere(query: FindAirportsQuery): Prisma.AirportWhereInput {
    const conditions: Prisma.AirportWhereInput[] = [
      { latitudeDeg: { not: null } },
      { longitudeDeg: { not: null } },
    ];

    if (query.country) {
      conditions.push({ isoCountry: query.country });
    }

    if (query.query) {
      const normalizedQuery = query.query.trim();

      if (normalizedQuery.length === 3) {
        conditions.push({
          OR: [
            { iataCode: { equals: normalizedQuery.toUpperCase() } },
            { name: { contains: normalizedQuery, mode: 'insensitive' } },
            {
              municipality: { contains: normalizedQuery, mode: 'insensitive' },
            },
            { ident: { contains: normalizedQuery, mode: 'insensitive' } },
          ],
        });
      } else {
        conditions.push({
          OR: [
            { name: { contains: normalizedQuery, mode: 'insensitive' } },
            {
              municipality: { contains: normalizedQuery, mode: 'insensitive' },
            },
            { ident: { contains: normalizedQuery, mode: 'insensitive' } },
            { keywords: { contains: normalizedQuery, mode: 'insensitive' } },
          ],
        });
      }
    }

    if (query.iataOnly) {
      conditions.push({ iataCode: { not: null } });
    }

    if (query.scheduledOnly) {
      conditions.push({ scheduledService: 'yes' });
    }

    if (query.type) {
      conditions.push({ type: query.type });
    }

    if (query.bounds) {
      const [south, west, north, east] = query.bounds.split(',').map(Number);

      if ([south, west, north, east].every((value) => Number.isFinite(value))) {
        conditions.push({ latitudeDeg: { gte: south, lte: north } });
        conditions.push({ longitudeDeg: { gte: west, lte: east } });
      }
    }

    return { AND: conditions };
  }
}
