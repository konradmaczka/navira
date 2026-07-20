import { Module } from '@nestjs/common';
import { FlightsModule } from '../flights/flights.module';
import { RouteService } from './route.service';

@Module({
  imports: [FlightsModule],
  providers: [RouteService],
  exports: [RouteService],
})
export class RoutingModule {}
