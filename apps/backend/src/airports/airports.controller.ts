import { Controller, Get, Query } from '@nestjs/common';
import { AirportsService } from './airports.service';

@Controller('airports')
export class AirportsController {
  constructor(private readonly airportsService: AirportsService) {}

  @Get()
  findAll(
    @Query('query') query?: string,
    @Query('country') country?: string,
    @Query('iataOnly') iataOnly?: string,
    @Query('scheduledOnly') scheduledOnly?: string,
    @Query('bounds') bounds?: string,
    @Query('type') type?: string,
  ) {
    return this.airportsService.findAll({
      query,
      country,
      iataOnly: iataOnly === 'true',
      scheduledOnly: scheduledOnly === 'true',
      bounds,
      type,
    });
  }
}
