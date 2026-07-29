import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ToursScraperService } from '../tours/tours-scraper.service';
import { toursScraperEnabled } from '../scraper-env';

@Injectable()
export class ToursScraperScheduler implements OnModuleInit {
  private readonly logger = new Logger(ToursScraperScheduler.name);
  private rainbowRunning = false;
  private itakaRunning = false;
  private tuiRunning = false;
  private dustrideRunning = false;
  private solisciRunning = false;

  constructor(private readonly toursScraperService: ToursScraperService) {}

  onModuleInit() {
    if (!toursScraperEnabled) {
      this.logger.log('Tours scraper disabled (SCRAPER_TOURS_ENABLED=false)');
      return;
    }

    void this.runScrape('startup');
  }

  @Cron(CronExpression.EVERY_HOUR)
  async scrapeHourly() {
    if (!toursScraperEnabled) {
      return;
    }

    await this.runScrape('cron');
  }

  private async runScrape(trigger: 'startup' | 'cron') {
    await Promise.all([
      this.runRainbowScrape(trigger),
      this.runItakaScrape(trigger),
      this.runTuiScrape(trigger),
      this.runDustrideScrape(trigger),
      this.runSolisciScrape(trigger),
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

  private async runDustrideScrape(trigger: 'startup' | 'cron') {
    if (this.dustrideRunning) {
      this.logger.warn(
        `Skipping Dustride ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.dustrideRunning = true;

    try {
      await this.toursScraperService.scrapeDustride();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.dustrideRunning = false;
    }
  }

  private async runSolisciScrape(trigger: 'startup' | 'cron') {
    if (this.solisciRunning) {
      this.logger.warn(
        `Skipping Solisci ${trigger} scrape because previous run is still active`,
      );
      return;
    }

    this.solisciRunning = true;

    try {
      await this.toursScraperService.scrapeSolisci();
    } catch {
      // Error already logged and persisted by the scraper service.
    } finally {
      this.solisciRunning = false;
    }
  }
}
