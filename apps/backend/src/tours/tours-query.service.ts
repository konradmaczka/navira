import { Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@urloper/database';

export type SearchToursQuery = {
  provider?: string | string[];
  destinationCountry?: string;
  destinationRegion?: string;
  departureAirport?: string;
  departureDateFrom?: string;
  departureDateTo?: string;
  priceMin?: number;
  priceMax?: number;
  mealType?: string;
  limit?: number;
};

type TourResult = {
  provider: string;
  title: string;
  offerType: string | null;
  destinationCountry: string | null;
  destinationRegion: string | null;
  destinationCity: string | null;
  departureCity: string | null;
  departureAirport: string | null;
  departureDate: Date | null;
  returnDate: Date | null;
  durationDays: number | null;
  price: Prisma.Decimal | null;
  pricePerPerson: Prisma.Decimal | null;
  currency: string | null;
  mealType: string | null;
  hotelRating: Prisma.Decimal | null;
  transportType: string | null;
  offerUrl: string;
};

@Injectable()
export class ToursQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: SearchToursQuery = {}): Promise<TourResult[]> {
    const where = this.buildWhere(query);

    return this.prisma.tour.findMany({
      where,
      select: {
        provider: true,
        title: true,
        offerType: true,
        destinationCountry: true,
        destinationRegion: true,
        destinationCity: true,
        departureCity: true,
        departureAirport: true,
        departureDate: true,
        returnDate: true,
        durationDays: true,
        price: true,
        pricePerPerson: true,
        currency: true,
        mealType: true,
        hotelRating: true,
        transportType: true,
        offerUrl: true,
      },
      orderBy: [{ pricePerPerson: 'asc' }, { departureDate: 'asc' }],
      take: query.limit ?? 50,
    });
  }

  private parseDate(date: string): Date | null {
    const isoMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (isoMatch) {
      return new Date(+isoMatch[1], +isoMatch[2] - 1, +isoMatch[3]);
    }

    const dmyMatch = date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

    if (dmyMatch) {
      return new Date(+dmyMatch[3], +dmyMatch[2] - 1, +dmyMatch[1]);
    }

    const slashMatch = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

    if (slashMatch) {
      return new Date(+slashMatch[3], +slashMatch[2] - 1, +slashMatch[1]);
    }

    return null;
  }

  private buildWhere(query: SearchToursQuery): Prisma.TourWhereInput {
    const conditions: Prisma.TourWhereInput[] = [];

    if (query.provider) {
      const providers = Array.isArray(query.provider)
        ? query.provider
        : [query.provider];

      conditions.push({
        provider:
          providers.length === 1
            ? providers[0].toLowerCase()
            : { in: providers.map((provider) => provider.toLowerCase()) },
      });
    }

    if (query.destinationCountry) {
      conditions.push({
        destinationCountry: {
          contains: query.destinationCountry,
          mode: 'insensitive',
        },
      });
    }

    if (query.destinationRegion) {
      conditions.push({
        destinationRegion: {
          contains: query.destinationRegion,
          mode: 'insensitive',
        },
      });
    }

    if (query.departureAirport) {
      conditions.push({
        OR: [
          {
            departureAirport: {
              contains: query.departureAirport,
              mode: 'insensitive',
            },
          },
          {
            departureCity: {
              contains: query.departureAirport,
              mode: 'insensitive',
            },
          },
        ],
      });
    }

    if (query.departureDateFrom) {
      const from = this.parseDate(query.departureDateFrom);

      if (from) {
        conditions.push({
          departureDate: {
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

    if (query.departureDateTo) {
      const to = this.parseDate(query.departureDateTo);

      if (to) {
        conditions.push({
          departureDate: {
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

    if (query.priceMin != null) {
      conditions.push({
        pricePerPerson: { gte: query.priceMin },
      });
    }

    if (query.priceMax != null) {
      conditions.push({
        pricePerPerson: { lte: query.priceMax },
      });
    }

    if (query.mealType) {
      conditions.push({
        mealType: { contains: query.mealType, mode: 'insensitive' },
      });
    }

    if (conditions.length === 0) {
      return {};
    }

    return { AND: conditions };
  }
}
