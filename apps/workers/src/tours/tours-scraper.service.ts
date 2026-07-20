import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaService } from '@urloper/database';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import { scrapeItaka } from './itaka.scraper';
import { scrapeRainbow } from './rainbow.scraper';
import { scrapeTui } from './tui.scraper';

type PersistToursOptions = {
  provider: string;
  scrapeScope: string;
  result: ScrapeResult;
  scrapedAt: Date;
};

const RAINBOW_PROVIDER = 'rainbow';
const ITAKA_PROVIDER = 'itaka';
const TUI_PROVIDER = 'tui';
const FRESH_SCRAPE_HOURS = 24;

@Injectable()
export class ToursScraperService {
  private readonly logger = new Logger(ToursScraperService.name);

  constructor(private readonly prisma: PrismaService) {}

  async scrapeRainbow() {
    await this.scrapeProvider(RAINBOW_PROVIDER, scrapeRainbow);
  }

  async scrapeItaka() {
    await this.scrapeProvider(ITAKA_PROVIDER, scrapeItaka);
  }

  async scrapeTui() {
    await this.scrapeProvider(TUI_PROVIDER, scrapeTui);
  }

  private async scrapeProvider(
    provider: string,
    scrapeAll: () => Promise<Map<string, ScrapeResult>>,
  ) {
    const freshlyScraped = await this.getFreshlyScrapedScopes(
      provider,
      FRESH_SCRAPE_HOURS,
    );
    const results = await scrapeAll();
    let skipped = 0;

    for (const [scope, result] of results) {
      if (freshlyScraped.has(scope)) {
        skipped += 1;
        this.logger.log(
          `Skipping ${provider} ${scope} - successful scrape within last ${FRESH_SCRAPE_HOURS}h`,
        );
        continue;
      }

      try {
        await this.runScopeScrape({
          provider,
          scrapeScope: scope,
          result,
          logLabel: `${provider} ${scope}`,
        });
      } catch {
        // Error already logged and persisted.
      }
    }

    if (skipped > 0) {
      this.logger.log(
        `Skipped ${skipped}/${results.size} ${provider} scopes with fresh scrape data`,
      );
    }
  }

  private async getFreshlyScrapedScopes(
    provider: string,
    maxAgeHours: number,
  ): Promise<Set<string>> {
    const scrapedSince = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000);
    const runs = await this.prisma.tourScrapeRun.groupBy({
      by: ['scrapeScope'],
      where: {
        provider,
        status: 'success',
        scrapedAt: { gte: scrapedSince },
      },
    });

    return new Set(runs.map((run) => run.scrapeScope));
  }

  private async runScopeScrape(options: {
    provider: string;
    scrapeScope: string;
    result: ScrapeResult;
    logLabel: string;
  }) {
    const scrapedAt = new Date();

    try {
      await this.persistTours({
        provider: options.provider,
        scrapeScope: options.scrapeScope,
        result: options.result,
        scrapedAt,
      });

      await this.prisma.tourScrapeRun.create({
        data: {
          provider: options.provider,
          scrapeScope: options.scrapeScope,
          scrapedAt,
          sourceUpdatedAt: options.result.sourceUpdatedAt,
          tourCount: options.result.tours.length,
          status: 'success',
        },
      });

      this.logger.log(
        `Scraped ${options.result.tours.length} ${options.logLabel}`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown scrape error';

      await this.prisma.tourScrapeRun.create({
        data: {
          provider: options.provider,
          scrapeScope: options.scrapeScope,
          scrapedAt,
          tourCount: 0,
          status: 'error',
          errorMessage: message,
        },
      });

      this.logger.error(`${options.logLabel} scrape failed: ${message}`);
      throw error;
    }
  }

  private async persistTours(options: PersistToursOptions) {
    for (const tour of options.result.tours) {
      const data = this.buildTourData(tour, options.provider);

      await this.prisma.tour.upsert({
        where: {
          provider_sourceId: {
            provider: options.provider,
            sourceId: tour.sourceId,
          },
        },
        create: { ...data, scrapedAt: options.scrapedAt },
        update: { ...data, scrapedAt: options.scrapedAt },
      });
    }
  }

  private buildTourData(
    tour: ScrapedTour,
    provider: string,
  ): Prisma.TourCreateInput {
    return {
      provider,
      sourceId: tour.sourceId,
      title: tour.title,
      offerType: tour.offerType,
      destinationCountry: tour.destinationCountry,
      destinationRegion: tour.destinationRegion,
      destinationCity: tour.destinationCity,
      departureCity: tour.departureCity,
      departureAirport: tour.departureAirport,
      departureDate: tour.departureDate,
      returnDate: tour.returnDate,
      durationDays: tour.durationDays,
      price: tour.price,
      pricePerPerson: tour.pricePerPerson,
      currency: tour.currency,
      mealType: tour.mealType,
      hotelRating: tour.hotelRating,
      transportType: tour.transportType,
      offerUrl: tour.offerUrl,
      imageUrl: tour.imageUrl,
    };
  }
}
