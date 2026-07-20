import { Controller, Get } from '@nestjs/common';
import { FlightsQueryService } from './flights-query.service';

@Controller('flights')
export class FlightsController {
  constructor(private readonly flightsQueryService: FlightsQueryService) {}

  @Get('destinations')
  getDestinations() {
    return this.flightsQueryService.getDestinationLabels();
  }
}
