import { Injectable } from '@nestjs/common';
import { FlightDirection, Prisma, PrismaService } from '@urloper/database';

export type SearchFlightsQuery = {
  sourceAirport?: string | string[];
  destinationIata?: string;
  originIata?: string;
  scheduledDateFrom?: string;
  scheduledDateTo?: string;
  scheduledTimeFrom?: string;
  scheduledTimeTo?: string;
  flightNo?: string;
  limit?: number;
};

type FlightResult = {
  flightNo: string;
  airline: string | null;
  scheduledDate: string;
  scheduledTime: string;
  sourceAirport: string;
  direction: FlightDirection;
  originIata: string | null;
  destinationIata: string | null;
  origin: string | null;
  destination: string | null;
  delayed: boolean;
  isCancelled: boolean;
  price: Prisma.Decimal | null;
  currency: string | null;
  provider: string;
  scheduledDatetime: Date;
  expectedDatetime: Date | null;
};

export type FlightSegment = {
  flightNo: string;
  originIata: string;
  destinationIata: string | null;
  scheduledDate: string;
  scheduledTime: string;
  departureDatetime: Date;
  arrivalDatetime: Date;
  price: number | null;
  currency: string | null;
};

@Injectable()
export class FlightsQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: SearchFlightsQuery = {}): Promise<FlightResult[]> {
    const normalizedQuery = this.normalizeQuery(query);
    const where = this.buildWhere(normalizedQuery);
    const flights = await this.prisma.flight.findMany({
      where,
      select: {
        flightNo: true,
        airline: true,
        scheduledDate: true,
        scheduledTime: true,
        sourceAirport: true,
        direction: true,
        originIata: true,
        destinationIata: true,
        origin: true,
        destination: true,
        delayed: true,
        isCancelled: true,
        price: true,
        currency: true,
        provider: true,
        scheduledDatetime: true,
        expectedDatetime: true,
      },
      orderBy: { scheduledDatetime: 'asc' },
      ...(query.limit != null ? { take: query.limit } : {}),
    });

    return flights;
  }

  async getDeparturesOnDate(
    airportIata: string,
    date: string,
  ): Promise<FlightSegment[]> {
    const airport = airportIata.toUpperCase();
    const parsedDate = this.parseScheduledDate(date);

    if (!parsedDate) {
      return [];
    }

    const flights = await this.prisma.flight.findMany({
      where: {
        sourceAirport: airport,
        isCancelled: false,
        destinationIata: { not: null },
        scheduledDatetime: {
          gte: new Date(
            parsedDate.getFullYear(),
            parsedDate.getMonth(),
            parsedDate.getDate(),
            0,
            0,
            0,
            0,
          ),
          lte: new Date(
            parsedDate.getFullYear(),
            parsedDate.getMonth(),
            parsedDate.getDate(),
            23,
            59,
            59,
            999,
          ),
        },
      },
      select: {
        flightNo: true,
        originIata: true,
        destinationIata: true,
        scheduledDate: true,
        scheduledTime: true,
        scheduledDatetime: true,
        expectedDatetime: true,
        price: true,
        currency: true,
      },
      orderBy: { scheduledDatetime: 'asc' },
    });

    return flights
      .filter((flight): flight is typeof flight & { destinationIata: string } =>
        Boolean(flight.destinationIata),
      )
      .map((flight) => this.toFlightSegment(flight, airport));
  }

  private toFlightSegment(
    flight: {
      flightNo: string;
      originIata: string | null;
      destinationIata: string;
      scheduledDate: string;
      scheduledTime: string;
      scheduledDatetime: Date;
      expectedDatetime: Date | null;
      price: Prisma.Decimal | null;
      currency: string | null;
    },
    fallbackOrigin: string,
  ): FlightSegment {
    const departureDatetime = flight.scheduledDatetime;
    const arrivalDatetime =
      flight.expectedDatetime ??
      new Date(departureDatetime.getTime() + 2 * 60 * 60 * 1000);

    return {
      flightNo: flight.flightNo,
      originIata: (flight.originIata ?? fallbackOrigin).toUpperCase(),
      destinationIata: flight.destinationIata.toUpperCase(),
      scheduledDate: flight.scheduledDate,
      scheduledTime: flight.scheduledTime,
      departureDatetime,
      arrivalDatetime,
      price: flight.price != null ? Number(flight.price) : null,
      currency: flight.currency,
    };
  }

  async getDestinationLabels(): Promise<
    Array<{ destination: string; destinationIata: string }>
  > {
    const flights = await this.prisma.flight.groupBy({
      by: ['destination', 'destinationIata'],
      where: {
        destination: { not: null },
        destinationIata: { not: null },
        direction: 'DEPARTURE',
      },
    });

    return flights
      .filter(
        (flight): flight is { destination: string; destinationIata: string } =>
          Boolean(flight.destination && flight.destinationIata),
      )
      .map((flight) => ({
        destination: flight.destination,
        destinationIata: flight.destinationIata.toUpperCase(),
      }));
  }

  async getRouteEdges(): Promise<Array<{ from: string; to: string }>> {
    const flights = await this.prisma.flight.findMany({
      where: {
        isCancelled: false,
        OR: [
          { direction: 'DEPARTURE', destinationIata: { not: null } },
          { direction: 'ARRIVAL', originIata: { not: null } },
        ],
      },
      select: {
        sourceAirport: true,
        direction: true,
        originIata: true,
        destinationIata: true,
      },
    });

    const edges: Array<{ from: string; to: string }> = [];
    const seen = new Set<string>();

    for (const flight of flights) {
      let from: string | null = null;
      let to: string | null = null;

      if (flight.direction === 'DEPARTURE' && flight.destinationIata) {
        from = flight.sourceAirport;
        to = flight.destinationIata;
      } else if (flight.direction === 'ARRIVAL' && flight.originIata) {
        from = flight.originIata;
        to = flight.sourceAirport;
      }

      if (!from || !to) {
        continue;
      }

      const key = `${from}->${to}`;

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      edges.push({
        from: from.toUpperCase(),
        to: to.toUpperCase(),
      });
    }

    return edges;
  }

  private normalizeQuery(query: SearchFlightsQuery): SearchFlightsQuery {
    const normalized = { ...query };

    const sourceAirports = this.normalizeSourceAirports(
      normalized.sourceAirport,
      normalized.originIata,
    );

    if (sourceAirports) {
      normalized.sourceAirport = sourceAirports;
      delete normalized.originIata;
    }

    if (normalized.destinationIata) {
      normalized.destinationIata = normalized.destinationIata.toUpperCase();
    }

    return normalized;
  }

  private normalizeSourceAirports(
    sourceAirport?: string | string[],
    originIata?: string,
  ): string[] | undefined {
    const codes: string[] = [];

    if (sourceAirport) {
      const list = Array.isArray(sourceAirport)
        ? sourceAirport
        : [sourceAirport];
      codes.push(...list.map((code) => code.toUpperCase()));
    }

    if (originIata) {
      codes.push(originIata.toUpperCase());
    }

    if (codes.length === 0) {
      return undefined;
    }

    return [...new Set(codes)];
  }

  private parseScheduledDate(date: string): Date | null {
    const isoMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (isoMatch) {
      return new Date(+isoMatch[1], +isoMatch[2] - 1, +isoMatch[3]);
    }

    const dmyMatch = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

    if (dmyMatch) {
      return new Date(+dmyMatch[3], +dmyMatch[2] - 1, +dmyMatch[1]);
    }

    return null;
  }

  private buildWhere(query: SearchFlightsQuery): Prisma.FlightWhereInput {
    const conditions: Prisma.FlightWhereInput[] = [];

    if (query.sourceAirport) {
      const sourceAirports = Array.isArray(query.sourceAirport)
        ? query.sourceAirport
        : [query.sourceAirport];

      conditions.push({
        sourceAirport:
          sourceAirports.length === 1
            ? sourceAirports[0]
            : { in: sourceAirports },
      });
    }

    if (query.destinationIata) {
      conditions.push({
        destinationIata: query.destinationIata.toUpperCase(),
      });
    }

    if (query.originIata) {
      conditions.push({
        originIata: query.originIata.toUpperCase(),
      });
    }

    if (query.scheduledDateFrom) {
      const from = this.parseScheduledDate(query.scheduledDateFrom);

      if (from) {
        conditions.push({
          scheduledDatetime: {
            gte: new Date(
              from.getFullYear(),
              from.getMonth(),
              from.getDate(),
              0,
              0,
              0,
              0,
            ),
          },
        });
      }
    }

    if (query.scheduledDateTo) {
      const to = this.parseScheduledDate(query.scheduledDateTo);

      if (to) {
        conditions.push({
          scheduledDatetime: {
            lte: new Date(
              to.getFullYear(),
              to.getMonth(),
              to.getDate(),
              23,
              59,
              59,
              999,
            ),
          },
        });
      }
    }

    if (query.scheduledTimeFrom) {
      conditions.push({ scheduledTime: { gte: query.scheduledTimeFrom } });
    }

    if (query.scheduledTimeTo) {
      conditions.push({ scheduledTime: { lte: query.scheduledTimeTo } });
    }

    if (query.flightNo) {
      conditions.push({
        flightNo: { contains: query.flightNo, mode: 'insensitive' },
      });
    }

    if (conditions.length === 0) {
      return {};
    }

    return { AND: conditions };
  }
}
