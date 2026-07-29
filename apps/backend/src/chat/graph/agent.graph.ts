import { Injectable, OnModuleInit } from '@nestjs/common';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { createSupervisor } from '@langchain/langgraph-supervisor';
import {
  getAirportsAgentPrompt,
  getFlightsAgentPrompt,
  getGeneralAgentPrompt,
  getPlannerAgentPrompt,
  getRoutingAgentPrompt,
  getToursAgentPrompt,
  getSupervisorPrompt,
} from './agents/agent-prompts';
import { GeminiProvider } from '../llm/gemini.provider';
import { ChatToolsFactory } from '../tools/chat-tools.factory';

@Injectable()
export class AgentGraph implements OnModuleInit {
  private graph!: ReturnType<AgentGraph['buildGraph']>;

  constructor(
    private readonly geminiProvider: GeminiProvider,
    private readonly chatToolsFactory: ChatToolsFactory,
  ) {}

  onModuleInit(): void {
    this.graph = this.buildGraph();
  }

  getGraph() {
    return this.graph;
  }

  private buildGraph() {
    const model = this.geminiProvider.createModel();

    const airportsAgent = createReactAgent({
      llm: model,
      tools: this.chatToolsFactory.createAirportsTools(),
      name: 'airports_agent',
      description:
        'Searches airports by name, IATA code, municipality, and coordinates.',
      prompt: getAirportsAgentPrompt(),
    });

    const flightsAgent = createReactAgent({
      llm: model,
      tools: this.chatToolsFactory.createFlightsTools(),
      name: 'flights_agent',
      description:
        'Queries the Urloper flight database for schedules, departures, arrivals, delays, and prices (scraped Ryanair data). Use for any flight listing or price question.',
      prompt: getFlightsAgentPrompt(),
    });

    const routingAgent = createReactAgent({
      llm: model,
      tools: this.chatToolsFactory.createRoutingTools(),
      name: 'routing_agent',
      description: 'Finds multi-leg routes and connections between airports.',
      prompt: getRoutingAgentPrompt(),
    });

    const toursAgent = createReactAgent({
      llm: model,
      tools: this.chatToolsFactory.createToursTools(),
      name: 'tours_agent',
      description:
        'Queries the Urloper tours database for package holiday offers (wycieczki) from Rainbow, Itaka, and TUI.',
      prompt: getToursAgentPrompt(),
    });

    const plannerAgent = createReactAgent({
      llm: model,
      tools: this.chatToolsFactory.createPlannerTools(),
      name: 'planner_agent',
      description:
        'Plans round-trip itineraries with connections, layovers, budget checks, and open-ended European destination search.',
      prompt: getPlannerAgentPrompt(),
    });

    const agents = [
      airportsAgent,
      flightsAgent,
      routingAgent,
      toursAgent,
      plannerAgent,
    ];
    const generalTools = this.chatToolsFactory.createGeneralTools();

    if (generalTools.length > 0) {
      const generalAgent = createReactAgent({
        llm: model,
        tools: generalTools,
        name: 'general_agent',
        description:
          'Searches the web for travel facts outside the Urloper database.',
        prompt: getGeneralAgentPrompt(),
      });

      agents.push(generalAgent);
    }

    const workflow = createSupervisor({
      agents,
      llm: model,
      prompt: getSupervisorPrompt(),
      outputMode: 'last_message',
      includeAgentName: 'inline',
    });

    return workflow.compile();
  }
}
