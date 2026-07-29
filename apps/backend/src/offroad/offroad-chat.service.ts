import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { Prisma, PrismaService } from '@navira/database';
import type {
  ChatMessageDto,
  ChatSessionDto,
  ChatStreamBody,
} from '../chat/chat.types';
import { OffroadAgentGraph } from './offroad-agent.graph';
import {
  extractStreamEventName,
  extractTokenContent,
  extractToolInput,
  extractToolOutput,
  serializeToolOutput,
  writeSseEvent,
} from '../chat/graph/stream.utils';
import type { GeoJsonFeatureCollection } from './offroad.types';

const DEFAULT_SESSION_TITLE = 'Nowa trasa';

type OffroadSessionContext = {
  kind: 'offroad';
  route?: GeoJsonFeatureCollection;
  distanceKm?: number;
  durationEstimateMin?: number;
};

type RoutePayload = {
  found: boolean;
  route?: GeoJsonFeatureCollection;
  distanceKm?: number;
  durationEstimateMin?: number;
};

export type OffroadSessionMessagesDto = {
  messages: ChatMessageDto[];
  route: {
    route: GeoJsonFeatureCollection;
    distanceKm: number;
    durationEstimateMin: number;
  } | null;
};

@Injectable()
export class OffroadChatService {
  private readonly logger = new Logger(OffroadChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentGraph: OffroadAgentGraph,
  ) {}

  async findAllSessions(): Promise<ChatSessionDto[]> {
    const sessions = await this.prisma.chatSession.findMany({
      where: {
        deletedAt: null,
        context: { path: ['kind'], equals: 'offroad' },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });

    return sessions.map((session) => this.toSessionDto(session));
  }

  async createSession(): Promise<ChatSessionDto> {
    const session = await this.prisma.chatSession.create({
      data: {
        title: DEFAULT_SESSION_TITLE,
        context: { kind: 'offroad' } satisfies OffroadSessionContext,
      },
      select: { id: true, title: true, createdAt: true, updatedAt: true },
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

  async findSessionMessages(
    sessionId: string,
  ): Promise<OffroadSessionMessagesDto> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      select: { id: true, context: true },
    });

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, content: true, createdAt: true },
    });

    return {
      messages: messages.map((message) => this.toMessageDto(message)),
      route: this.routeFromContext(session.context),
    };
  }

  async clearSessionRoute(sessionId: string): Promise<void> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      select: { id: true, context: true },
    });

    if (!session) {
      throw new NotFoundException('Session not found');
    }

    await this.prisma.chatSession.update({
      where: { id: sessionId },
      data: {
        context: { kind: 'offroad' } satisfies OffroadSessionContext,
      },
    });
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

      await this.prisma.chatSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
      });

      await this.streamAssistantResponse(sessionId, res);
      return;
    }

    const trimmedMessage = body.message?.trim() ?? '';

    if (!trimmedMessage) {
      res.status(400).json({ message: 'Message cannot be empty' });
      return;
    }

    await this.prisma.chatMessage.create({
      data: { sessionId, role: 'user', content: trimmedMessage },
    });

    if (session.title === DEFAULT_SESSION_TITLE) {
      await this.prisma.chatSession.update({
        where: { id: sessionId },
        data: { title: this.buildSessionTitle(trimmedMessage) },
      });
    } else {
      await this.prisma.chatSession.update({
        where: { id: sessionId },
        data: { updatedAt: new Date() },
      });
    }

    await this.streamAssistantResponse(sessionId, res);
  }

  private async streamAssistantResponse(
    sessionId: string,
    res: Response,
  ): Promise<void> {
    const storedMessages = await this.prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: { role: true, content: true },
    });

    const llmMessages = storedMessages.map((message) =>
      message.role === 'assistant'
        ? new AIMessage(message.content)
        : new HumanMessage(message.content),
    );

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let assistantContent = '';

    try {
      const eventStream = this.agentGraph
        .getGraph()
        .streamEvents({ messages: llmMessages }, { version: 'v2' });

      for await (const event of eventStream) {
        if (event.event === 'on_tool_start') {
          const toolName = extractStreamEventName(event.name);
          const input = extractToolInput(event.data);

          this.logger.log(`Offroad tool start: ${toolName}`);
          writeSseEvent(res, 'tool_start', { name: toolName, input });
          continue;
        }

        if (event.event === 'on_tool_end') {
          const toolName = extractStreamEventName(event.name);
          const output = serializeToolOutput(extractToolOutput(event.data));

          this.logger.log(`Offroad tool end: ${toolName}`);
          writeSseEvent(res, 'tool_end', { name: toolName });

          if (toolName === 'plan_offroad_route') {
            const routePayload = this.parseRoutePayload(output);

            if (routePayload?.found && routePayload.route) {
              const routeEvent = {
                route: routePayload.route,
                distanceKm: routePayload.distanceKm ?? 0,
                durationEstimateMin: routePayload.durationEstimateMin ?? 0,
              };

              await this.saveSessionRoute(sessionId, routeEvent);
              writeSseEvent(res, 'route', routeEvent);
            }
          }

          continue;
        }

        if (event.event !== 'on_chat_model_stream') {
          continue;
        }

        const token = extractTokenContent(event.data?.chunk);

        if (!token) {
          continue;
        }

        assistantContent += token;
        writeSseEvent(res, 'token', { content: token });
      }

      if (assistantContent) {
        await this.prisma.chatMessage.create({
          data: { sessionId, role: 'assistant', content: assistantContent },
        });

        await this.prisma.chatSession.update({
          where: { id: sessionId },
          data: { updatedAt: new Date() },
        });
      }

      writeSseEvent(res, 'done', { sessionId });
      res.end();
    } catch (error) {
      this.logger.error(
        `Offroad stream error: ${error instanceof Error ? error.message : String(error)}`,
      );
      writeSseEvent(res, 'error', {
        message:
          error instanceof Error
            ? error.message
            : 'Failed to generate response',
      });
      res.end();
    }
  }

  private async saveSessionRoute(
    sessionId: string,
    routeEvent: {
      route: GeoJsonFeatureCollection;
      distanceKm: number;
      durationEstimateMin: number;
    },
  ): Promise<void> {
    const context: OffroadSessionContext = {
      kind: 'offroad',
      route: routeEvent.route,
      distanceKm: routeEvent.distanceKm,
      durationEstimateMin: routeEvent.durationEstimateMin,
    };

    await this.prisma.chatSession.update({
      where: { id: sessionId },
      data: { context: context as unknown as Prisma.InputJsonValue },
    });
  }

  private routeFromContext(
    context: unknown,
  ): OffroadSessionMessagesDto['route'] {
    if (!context || typeof context !== 'object') return null;

    const ctx = context as OffroadSessionContext;

    if (!ctx.route || typeof ctx.distanceKm !== 'number') return null;

    return {
      route: ctx.route,
      distanceKm: ctx.distanceKm,
      durationEstimateMin: ctx.durationEstimateMin ?? 0,
    };
  }

  private parseRoutePayload(output: string): RoutePayload | null {
    try {
      return JSON.parse(output) as RoutePayload;
    } catch {
      return null;
    }
  }

  private buildSessionTitle(message: string): string {
    const normalized = message.replace(/\s+/g, ' ').trim();

    return normalized.length <= 40
      ? normalized
      : `${normalized.slice(0, 40).trim()}…`;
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
