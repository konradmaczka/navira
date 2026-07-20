import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '@urloper/database';
import { FlightsScraperService } from './flights/flights-scraper.service';
import { FlightsScraperScheduler } from './schedulers/flights-scraper.scheduler';
import { ToursScraperService } from './tours/tours-scraper.service';
import { ToursScraperScheduler } from './schedulers/tours-scraper.scheduler';

@Module({
  imports: [ScheduleModule.forRoot(), PrismaModule],
  providers: [
    FlightsScraperService,
    FlightsScraperScheduler,
    ToursScraperService,
    ToursScraperScheduler,
  ],
})
export class WorkersModule {}
