import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { FlightsScraperService } from '../flights/flights-scraper.service';
import { flightsScraperEnabled } from '../scraper-env';

@Injectable()
export class FlightsScraperScheduler implements OnModuleInit {
  private readonly logger = new Logger(FlightsScraperScheduler.name);
  private ryanairRunning = false;
  private wizzairRunning = false;

  constructor(private readonly flightsScraperService: FlightsScraperService) {}

  onModuleInit() {
    if (!flightsScraperEnabled) {
      this.logger.log(
        'Flights scraper disabled (SCRAPER_FLIGHTS_ENABLED=false)',
      );
      return;
    }

    void this.runScrape('startup');
  }

  @Cron(CronExpression.EVERY_HOUR)
  async scrapeHourly() {
    if (!flightsScraperEnabled) {
      return;
    }

    await this.runScrape('cron');
  }

  private async runScrape(trigger: 'startup' | 'cron') {
    await Promise.all([
      this.runRyanairScrape(trigger),
      this.runWizzairScrape(trigger),
    ]);
  }

  private async runRyanairScrape(trigger: 'startup' | 'cron') {
    if (this.ryanairRunning) {
      this.logger.warn(
        `Skipping Ryanair ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.ryanairRunning = true;

    try {
      await this.flightsScraperService.scrapeRyanair();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.ryanairRunning = false;
    }
  }

  private async runWizzairScrape(trigger: 'startup' | 'cron') {
    if (this.wizzairRunning) {
      this.logger.warn(
        `Skipping Wizzair ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.wizzairRunning = true;

    try {
      await this.flightsScraperService.scrapeWizzair();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.wizzairRunning = false;
    }
  }
}
