import { Module } from '@nestjs/common';
import { ToursQueryService } from './tours-query.service';

@Module({
  providers: [ToursQueryService],
  exports: [ToursQueryService],
})
export class ToursModule {}
