import { Module } from '@nestjs/common';
import { OffroadController } from './offroad.controller';
import { OffroadQueryService } from './offroad-query.service';
import { OffroadRoutingService } from './offroad-routing.service';
import { OffroadGpxService } from './offroad-gpx.service';
import { OffroadChatService } from './offroad-chat.service';
import { OffroadAgentGraph } from './offroad-agent.graph';
import { OffroadToolsFactory } from './offroad-tools.factory';
import { GeminiProvider } from '../chat/llm/gemini.provider';

@Module({
  controllers: [OffroadController],
  providers: [
    OffroadQueryService,
    OffroadRoutingService,
    OffroadGpxService,
    OffroadChatService,
    OffroadAgentGraph,
    OffroadToolsFactory,
    GeminiProvider,
  ],
})
export class OffroadModule {}
