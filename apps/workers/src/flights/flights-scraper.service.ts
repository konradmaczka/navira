import { Injectable, Logger } from '@nestjs/common';
import { FlightDirection, Prisma, PrismaService } from '@urloper/database';
import type { ScrapeResult, ScrapedFlight } from './flight-scraper.types';
import {
  fetchRyanairActiveAirports,
  scrapeRyanairDeparturesForAirport,
} from './ryanair.scraper';
import {
  fetchWizzairActiveAirports,
  scrapeWizzairDeparturesForAirport,
} from './wizzair.scraper';

type PersistFlightsOptions = {
  provider: string;
  sourceAirport: string;
  direction: FlightDirection;
  result: ScrapeResult;
  scrapedAt: Date;
};

const RYANAIR_PROVIDER = 'ryanair';
const WIZZAIR_PROVIDER = 'wizzair';
const FRESH_SCRAPE_HOURS = 24;

@Injectable()
export class FlightsScraperService {
  private readonly logger = new Logger(FlightsScraperService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scrapeRyanair() {
    const airports = await fetchRyanairActiveAirports();
    const freshlyScraped = await this.getFreshlyScrapedAirports(
      RYANAIR_PROVIDER,
      FlightDirection.DEPARTURE,
      FRESH_SCRAPE_HOURS,
    );

    let skipped = 0;

    for (const airport of airports) {
      if (freshlyScraped.has(airport.code)) {
        skipped += 1;
        this.logger.log(
          `Skipping Ryanair ${airport.code} departures - successful scrape within last ${FRESH_SCRAPE_HOURS}h`,
        );
        continue;
      }

      try {
        await this.runProviderScrape({
          provider: RYANAIR_PROVIDER,
          sourceAirport: airport.code,
          direction: FlightDirection.DEPARTURE,
          scrape: () => scrapeRyanairDeparturesForAirport(airport.code),
          logLabel: `Ryanair ${airport.code} departures`,
        });
      } catch {
        // Error already logged and persisted by runProviderScrape.
      }
    }

    if (skipped > 0) {
      this.logger.log(
        `Skipped ${skipped}/${airports.length} Ryanair airports with fresh scrape data`,
      );
    }
  }

  async scrapeWizzair() {
    const airports = await fetchWizzairActiveAirports();
    const freshlyScraped = await this.getFreshlyScrapedAirports(
      WIZZAIR_PROVIDER,
      FlightDirection.DEPARTURE,
      FRESH_SCRAPE_HOURS,
    );

    let skipped = 0;

    for (const airport of airports) {
      if (freshlyScraped.has(airport.code)) {
        skipped += 1;
        this.logger.log(
          `Skipping Wizzair ${airport.code} departures - successful scrape within last ${FRESH_SCRAPE_HOURS}h`,
        );
        continue;
      }

      try {
        await this.runProviderScrape({
          provider: WIZZAIR_PROVIDER,
          sourceAirport: airport.code,
          direction: FlightDirection.DEPARTURE,
          scrape: () => scrapeWizzairDeparturesForAirport(airport.code),
          logLabel: `Wizzair ${airport.code} departures`,
        });
      } catch {
        // Error already logged and persisted by runProviderScrape.
      }
    }

    if (skipped > 0) {
      this.logger.log(
        `Skipped ${skipped}/${airports.length} Wizzair airports with fresh scrape data`,
      );
    }
  }

  private async getFreshlyScrapedAirports(
    provider: string,
    direction: FlightDirection,
    maxAgeHours: number,
  ): Promise<Set<string>> {
    const scrapedSince = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);
    const runs = await this.prisma.flightScrapeRun.groupBy({
      by: ['sourceAirport'],
      where: {
        provider,
        direction,
        status: 'success',
        scrapedAt: { gte: scrapedSince },
      },
    });

    return new Set(runs.map((run) => run.sourceAirport));
  }

  private async runProviderScrape(options: {
    provider: string;
    sourceAirport: string;
    direction: FlightDirection;
    scrape: () => Promise<ScrapeResult>;
    logLabel: string;
  }) {
    const scrapedAt = new Date();

    try {
      const result = await options.scrape();

      await this.persistFlights({
        provider: options.provider,
        sourceAirport: options.sourceAirport,
        direction: options.direction,
        result,
        scrapedAt,
      });

      await this.prisma.flightScrapeRun.create({
        data: {
          provider: options.provider,
          sourceAirport: options.sourceAirport,
          direction: options.direction,
          scrapedAt,
          sourceUpdatedAt: result.sourceUpdatedAt,
          flightCount: result.flights.length,
          status: 'success',
        },
      });

      this.logger.log(`Scraped ${result.flights.length} ${options.logLabel}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown scrape error';

      await this.prisma.flightScrapeRun.create({
        data: {
          provider: options.provider,
          sourceAirport: options.sourceAirport,
          direction: options.direction,
          scrapedAt,
          flightCount: 0,
          status: 'error',
          errorMessage: message,
        },
      });

      this.logger.error(`${options.logLabel} scrape failed: ${message}`);
      throw error;
    }
  }

  private async persistFlights(options: PersistFlightsOptions) {
    for (const flight of options.result.flights) {
      const data = this.buildFlightData(flight, options);

      await this.prisma.flight.upsert({
        where: {
          provider_sourceId: {
            provider: options.provider,
            sourceId: flight.sourceId,
          },
        },
        create: { ...data, scrapedAt: options.scrapedAt },
        update: { ...data, scrapedAt: options.scrapedAt },
      });
    }
  }

  private buildFlightData(
    flight: ScrapedFlight,
    options: Pick<
      PersistFlightsOptions,
      'provider' | 'sourceAirport' | 'direction'
    >,
  ): Prisma.FlightCreateInput {
    return {
      provider: options.provider,
      sourceId: flight.sourceId,
      sourceFlightId: flight.sourceFlightId,
      sourceAirport: flight.originIata ?? options.sourceAirport,
      direction: options.direction,
      flightNo: flight.flightNo,
      scheduledDatetime: flight.scheduledDatetime,
      scheduledDate: flight.scheduledDate,
      scheduledTime: flight.scheduledTime,
      expectedDatetime: flight.expectedDatetime,
      airline: flight.airline,
      airlineIcao: flight.airlineIcao,
      delayed: flight.delayed,
      delay: flight.delay,
      terminal: flight.terminal,
      checkInNo: flight.checkInNo,
      gateId: flight.gateId,
      destination: flight.destination,
      destinationIata: flight.destinationIata,
      origin: flight.origin,
      originIata: flight.originIata,
      isCancelled: flight.isCancelled,
      statusPl: flight.statusPl,
      statusEn: flight.statusEn,
      price: flight.price ?? null,
      currency: flight.currency ?? null,
    };
  }
}
