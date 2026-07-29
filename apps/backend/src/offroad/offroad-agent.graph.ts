import { Injectable, OnModuleInit } from '@nestjs/common';
import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { GeminiProvider } from '../chat/llm/gemini.provider';
import { OffroadToolsFactory } from './offroad-tools.factory';
import { getOffroadAgentPrompt } from './offroad-agent-prompts';

@Injectable()
export class OffroadAgentGraph implements OnModuleInit {
  private graph!: ReturnType<typeof createReactAgent>;

  constructor(
    private readonly geminiProvider: GeminiProvider,
    private readonly toolsFactory: OffroadToolsFactory,
  ) {}

  onModuleInit(): void {
    const model = this.geminiProvider.createModel();
    const tools = this.toolsFactory.createTools();

    this.graph = createReactAgent({
      llm: model,
      tools,
      prompt: getOffroadAgentPrompt(),
    });
  }

  getGraph() {
    return this.graph;
  }
}
