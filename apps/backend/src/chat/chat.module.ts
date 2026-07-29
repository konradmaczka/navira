import { Module } from '@nestjs/common';
import { AirportsModule } from '../airports/airports.module';
import { RoutingModule } from '../routing/routing.module';
import { FlightsModule } from '../flights/flights.module';
import { TripPlannerModule } from '../trip-planner/trip-planner.module';
import { ToursModule } from '../tours/tours.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { AgentGraph } from './graph/agent.graph';
import { GeminiProvider } from './llm/gemini.provider';
import { ChatToolsFactory } from './tools/chat-tools.factory';

import { TripSummaryEnricherService } from './trip-summary.enricher';

@Module({
  imports: [
    AirportsModule,
    FlightsModule,
    RoutingModule,
    TripPlannerModule,
    ToursModule,
  ],
  controllers: [ChatController],
  providers: [
    ChatService,
    GeminiProvider,
    ChatToolsFactory,
    AgentGraph,
    TripSummaryEnricherService,
  ],
})
export class ChatModule {}
