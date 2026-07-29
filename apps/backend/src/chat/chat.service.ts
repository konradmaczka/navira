import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { Prisma, PrismaService } from '@navira/database';
import type {
  ChatMessageDto,
  ChatSessionDto,
  ChatStreamBody,
  TripContext,
} from './chat.types';
import { AgentGraph } from './graph/agent.graph';
import {
  extractAgentNs,
  extractStreamEventName,
  extractTokenContent,
  extractToolInput,
  extractToolOutput,
  isSupervisorModelStream,
  serializeToolOutput,
  writeSseEvent,
} from './graph/stream.utils';
import {
  buildTripSearchKey,
  parseTripPlannerToolOutput,
  TripSummaryEnricherService,
  type TripPlannerToolPayload,
} from './trip-summary.enricher';
import { createLangfuseHandlers } from './observability/langfuse.handler';
import { runWithTripPlannerExcludes } from '../trip-planner/trip-planner-request.context';

const DEFAULT_SESSION_TITLE = 'Nowa rozmowa';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentGraph: AgentGraph,
    private readonly tripSummaryEnricher: TripSummaryEnricherService,
  ) {}

  async findAllSessions(): Promise<ChatSessionDto[]> {
    const sessions = await this.prisma.chatSession.findMany({
      where: {
        deletedAt: null,
        NOT: { context: { path: ['kind'], equals: 'offroad' } },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return sessions.map((session) => this.toSessionDto(session));
  }

  async createSession(): Promise<ChatSessionDto> {
    const session = await this.prisma.chatSession.create({
      data: {},
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return this.toSessionDto(session);
  }

  async deleteSession(sessionId: string): Promise<void> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      select: { id: true },
    });

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    await this.prisma.chatSession.update({
      where: { id: sessionId },
      data: { deletedAt: new Date() },
    });
  }

  async findSessionMessages(sessionId: string): Promise<ChatMessageDto[]> {
    await this.ensureSessionExists(sessionId);

    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        role: true,
        content: true,
        createdAt: true,
      },
    });

    return messages.map((message) => this.toMessageDto(message));
  }

  async streamMessage(
    sessionId: string,
    body: ChatStreamBody,
    res: Response,
  ): Promise<void> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, deletedAt: null },
    });

    if (!session) {
      res.status(404).json({ message: 'Session not found' });
      return;
    }

    const mergedContext = this.mergeContext(
      session.context as TripContext | null,
      body.context,
    );

    if (body.retry) {
      const lastAssistant = await this.prisma.chatMessage.findFirst({
        where: { sessionId, role: 'assistant' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });

      if (lastAssistant) {
        await this.prisma.chatMessage.delete({
          where: { id: lastAssistant.id },
        });
      }

      const lastUserMessage = await this.prisma.chatMessage.findFirst({
        where: { sessionId, role: 'user' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });

      if (!lastUserMessage) {
        res.status(400).json({ message: 'No user message to retry' });
        return;
      }

      if (mergedContext) {
        await this.prisma.chatSession.update({
          where: { id: sessionId },
          data: { context: mergedContext, updatedAt: new Date() },
        });
      } else {
        await this.prisma.chatSession.update({
          where: { id: sessionId },
          data: { updatedAt: new Date() },
        });
      }

      await runWithTripPlannerExcludes(
        mergedContext?.shownTripDestinations ?? [],
        () => this.streamAssistantResponse(sessionId, mergedContext, res),
      );
      return;
    }

    const trimmedMessage = body.message?.trim() ?? '';

    if (!trimmedMessage) {
      res.status(400).json({ message: 'Message cannot be empty' });
      return;
    }

    await this.prisma.chatMessage.create({
      data: {
        sessionId,
        role: 'user',
        content: trimmedMessage,
      },
    });

    const sessionUpdate: {
      context?: TripContext;
      title?: string;
    } = {};

    if (mergedContext) {
      sessionUpdate.context = mergedContext;
    }

    if (session.title === DEFAULT_SESSION_TITLE) {
      sessionUpdate.title = this.buildSessionTitle(trimmedMessage);
    }

    if (Object.keys(sessionUpdate).length > 0) {
      await this.prisma.chatSession.update({
        where: { id: sessionId },
        data: sessionUpdate,
      });
    } else {
      await this.prisma.chatSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
      });
    }

    await runWithTripPlannerExcludes(
      mergedContext?.shownTripDestinations ?? [],
      () => this.streamAssistantResponse(sessionId, mergedContext, res),
    );
  }

  private async streamAssistantResponse(
    sessionId: string,
    mergedContext: TripContext | undefined,
    res: Response,
  ): Promise<void> {
    const storedMessages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        content: true,
      },
    });

    const contextPrefix = this.buildContextPrefix(mergedContext);
    const llmMessages = storedMessages.map((message, index) => {
      if (message.role === 'assistant') {
        return new AIMessage(message.content);
      }

      const isLatestUserMessage =
        index === storedMessages.length - 1 && message.role === 'user';

      return new HumanMessage(
        isLatestUserMessage
          ? `${contextPrefix}${message.content}`
          : message.content,
      );
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const callbacks = createLangfuseHandlers(sessionId, mergedContext);
    let assistantContent = '';
    let tripPlannerSummary: string | null = null;
    let tripPlannerPayload: TripPlannerToolPayload | null = null;

    try {
      const eventStream = this.agentGraph
        .getGraph()
        .streamEvents({ messages: llmMessages }, { version: 'v2', callbacks });

      for await (const event of eventStream) {
        if (event.event === 'on_tool_start') {
          const toolName = extractStreamEventName(event.name);
          const input = extractToolInput(event.data);

          this.logger.log(`Tool start: ${toolName}`);

          await this.prisma.chatToolCall.create({
            data: {
              id: event.run_id,
              sessionId,
              toolName,
              input: this.toJsonValue(input),
              status: 'running',
              agentNs: extractAgentNs(event.metadata),
            },
          });

          writeSseEvent(res, 'tool_start', {
            name: toolName,
            input,
          });
          continue;
        }

        if (event.event === 'on_tool_end') {
          const toolName = extractStreamEventName(event.name);
          const output = serializeToolOutput(extractToolOutput(event.data));

          this.logger.log(`Tool end: ${toolName}`);

          if (toolName === 'search_trip_itineraries') {
            const payload = parseTripPlannerToolOutput(output);

            if (payload) {
              tripPlannerPayload = payload;
              tripPlannerSummary = await this.tripSummaryEnricher.enrich(
                payload,
                mergedContext?.locale,
              );
            }
          }

          await this.prisma.chatToolCall.update({
            where: { id: event.run_id },
            data: {
              output,
              status: 'completed',
              completedAt: new Date(),
            },
          });

          writeSseEvent(res, 'tool_end', {
            name: toolName,
            output,
          });
          continue;
        }

        if (event.event === 'on_tool_error') {
          const toolName = extractStreamEventName(event.name);
          const error = this.extractToolError(event.data);

          this.logger.error(
            `Tool error: ${toolName} [session=${sessionId}, run=${event.run_id}] ${error}`,
          );

          await this.prisma.chatToolCall.update({
            where: { id: event.run_id },
            data: {
              status: 'error',
              error,
              completedAt: new Date(),
            },
          });
          continue;
        }

        if (event.event !== 'on_chat_model_stream') {
          continue;
        }

        if (!isSupervisorModelStream(event.metadata)) {
          continue;
        }

        if (tripPlannerSummary) {
          continue;
        }

        const token = extractTokenContent(event.data?.chunk);

        if (!token) {
          continue;
        }

        assistantContent += token;
        writeSseEvent(res, 'token', { content: token });
      }

      if (tripPlannerSummary) {
        assistantContent = tripPlannerSummary;
        writeSseEvent(res, 'token', { content: tripPlannerSummary });
      }

      if (tripPlannerPayload) {
        await this.persistShownTripDestinations(
          sessionId,
          mergedContext,
          tripPlannerPayload,
        );
      }

      if (assistantContent) {
        await this.prisma.chatMessage.create({
          data: {
            sessionId,
            role: 'assistant',
            content: assistantContent,
          },
        });

        await this.prisma.chatSession.update({
          where: { id: sessionId },
          data: { updatedAt: new Date() },
        });
      }

      writeSseEvent(res, 'done', { sessionId });
      res.end();
    } catch (error) {
      writeSseEvent(res, 'error', {
        message:
          error instanceof Error
            ? error.message
            : 'Failed to generate response',
      });
      res.end();
    }
  }

  private toJsonValue(value: unknown): Prisma.InputJsonValue {
    if (value === undefined || value === null) {
      return {};
    }

    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }

    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private extractToolError(data: unknown): string {
    if (!data || typeof data !== 'object' || !('error' in data)) {
      return 'Unknown tool error';
    }

    const error = (data as { error?: unknown }).error;

    if (error instanceof Error) {
      return error.message;
    }

    if (typeof error === 'string') {
      return error;
    }

    return JSON.stringify(error ?? 'Unknown tool error');
  }

  private async ensureSessionExists(sessionId: string): Promise<void> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      select: { id: true },
    });

    if (!session) {
      throw new NotFoundException('Session not found');
    }
  }

  private mergeContext(
    storedContext: TripContext | null,
    requestContext?: TripContext,
  ): TripContext | undefined {
    const merged = {
      ...(storedContext ?? {}),
      ...(requestContext ?? {}),
    };

    const searchAnchorChanged =
      (requestContext?.startDate !== undefined &&
        requestContext.startDate !== storedContext?.startDate) ||
      (requestContext?.endDate !== undefined &&
        requestContext.endDate !== storedContext?.endDate) ||
      (requestContext?.startLocation !== undefined &&
        requestContext.startLocation !== storedContext?.startLocation);

    if (searchAnchorChanged) {
      delete merged.shownTripDestinations;
      delete merged.lastTripSearchKey;
    }

    if (
      !merged.startLocation &&
      !merged.startDate &&
      !merged.endDate &&
      !merged.locale &&
      !merged.shownTripDestinations?.length
    ) {
      return undefined;
    }

    return merged;
  }

  private async persistShownTripDestinations(
    sessionId: string,
    mergedContext: TripContext | undefined,
    payload: TripPlannerToolPayload,
  ): Promise<void> {
    if (!payload.result.found || payload.result.options.length === 0) {
      return;
    }

    const searchKey = buildTripSearchKey(payload.query);
    const newDestinations = payload.result.options.map(
      (option) => option.destinationIata,
    );
    const previousShown = mergedContext?.shownTripDestinations ?? [];
    const shownTripDestinations =
      mergedContext?.lastTripSearchKey === searchKey
        ? [...new Set([...previousShown, ...newDestinations])]
        : newDestinations;

    const updatedContext: TripContext = {
      ...(mergedContext ?? {}),
      shownTripDestinations,
      lastTripSearchKey: searchKey,
    };

    await this.prisma.chatSession.update({
      where: { id: sessionId },
      data: { context: updatedContext },
    });
  }

  private buildContextPrefix(context?: TripContext): string {
    const today = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Europe/Warsaw',
    });
    const parts = [`data=${today}`];

    if (context?.startLocation) {
      parts.push(`originAirport=${context.startLocation}`);
    }

    if (context?.startDate) {
      parts.push(`tripStartDate=${context.startDate}`);
    }

    if (context?.endDate) {
      parts.push(`tripEndDate=${context.endDate}`);
    }

    if (context?.locale) {
      parts.push(`locale=${context.locale}`);
    }

    return `[Trip context: ${parts.join(', ')}]\n\n`;
  }

  private buildSessionTitle(message: string): string {
    const normalized = message.replace(/\s+/g, ' ').trim();

    if (normalized.length <= 40) {
      return normalized;
    }

    return `${normalized.slice(0, 40).trim()}…`;
  }

  private toSessionDto(session: {
    id: string;
    title: string;
    createdAt: Date;
    updatedAt: Date;
  }): ChatSessionDto {
    return {
      id: session.id,
      title: session.title,
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
  }

  private toMessageDto(message: {
    id: string;
    role: string;
    content: string;
    createdAt: Date;
  }): ChatMessageDto {
    return {
      id: message.id,
      role: message.role as ChatMessageDto['role'],
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
