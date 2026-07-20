import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ToursScraperService } from '../tours/tours-scraper.service';

@Injectable()
export class ToursScraperScheduler implements OnModuleInit {
  private readonly logger = new Logger(ToursScraperScheduler.name);
  private rainbowRunning = false;
  private itakaRunning = false;
  private tuiRunning = false;

  constructor(private readonly toursScraperService: ToursScraperService) {}

  onModuleInit() {
    void this.runScrape('startup');
  }

  @Cron(CronExpression.EVERY_HOUR)
  async scrapeHourly() {
    await this.runScrape('cron');
  }

  private async runScrape(trigger: 'startup' | 'cron') {
    await Promise.all([
      this.runRainbowScrape(trigger),
      this.runItakaScrape(trigger),
      this.runTuiScrape(trigger),
    ]);
  }

  private async runRainbowScrape(trigger: 'startup' | 'cron') {
    if (this.rainbowRunning) {
      this.logger.warn(
        `Skipping Rainbow ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.rainbowRunning = true;

    try {
      await this.toursScraperService.scrapeRainbow();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.rainbowRunning = false;
    }
  }

  private async runItakaScrape(trigger: 'startup' | 'cron') {
    if (this.itakaRunning) {
      this.logger.warn(
        `Skipping Itaka ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.itakaRunning = true;

    try {
      await this.toursScraperService.scrapeItaka();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.itakaRunning = false;
    }
  }

  private async runTuiScrape(trigger: 'startup' | 'cron') {
    if (this.tuiRunning) {
      this.logger.warn(
        `Skipping TUI ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.tuiRunning = true;

    try {
      await this.toursScraperService.scrapeTui();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.tuiRunning = false;
    }
  }
}
