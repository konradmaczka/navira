import { Module } from '@nestjs/common';
import { AirportsModule } from '../airports/airports.module';
import { FlightsModule } from '../flights/flights.module';
import { TripPlannerService } from './trip-planner.service';

@Module({
  imports: [FlightsModule, AirportsModule],
  providers: [TripPlannerService],
  exports: [TripPlannerService],
})
export class TripPlannerModule {}
