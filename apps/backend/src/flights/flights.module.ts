import { Module } from '@nestjs/common';
import { FlightsController } from './flights.controller';
import { FlightsQueryService } from './flights-query.service';

@Module({
  controllers: [FlightsController],
  providers: [FlightsQueryService],
  exports: [FlightsQueryService],
})
export class FlightsModule {}
