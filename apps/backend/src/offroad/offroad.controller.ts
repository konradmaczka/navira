import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { OffroadQueryService } from './offroad-query.service';
import { OffroadRoutingService } from './offroad-routing.service';
import { OffroadGpxService } from './offroad-gpx.service';
import { OffroadChatService } from './offroad-chat.service';
import type {
  BboxQuery,
  RouteQuery,
  GeoJsonFeatureCollection,
} from './offroad.types';
import type { ChatStreamBody } from '../chat/chat.types';

@Controller('offroad')
export class OffroadController {
  constructor(
    private readonly queryService: OffroadQueryService,
    private readonly routingService: OffroadRoutingService,
    private readonly gpxService: OffroadGpxService,
    private readonly chatService: OffroadChatService,
  ) {}

  @Get('roads')
  async getRoads(
    @Query('minLon') minLon: string,
    @Query('minLat') minLat: string,
    @Query('maxLon') maxLon: string,
    @Query('maxLat') maxLat: string,
  ) {
    const bbox = this.parseBbox(minLon, minLat, maxLon, maxLat);
    return this.queryService.getRoadsInBbox(bbox);
  }

  @Get('status')
  async getStatus() {
    const hasData = await this.queryService.hasData();
    return { hasData };
  }

  @Post('route')
  async planRoute(
    @Body()
    body: {
      start: { lat: number; lon: number };
      end: { lat: number; lon: number };
    },
  ) {
    const query: RouteQuery = { start: body.start, end: body.end };
    const result = await this.routingService.findRoute(query);

    if (!result) {
      return { found: false };
    }

    return { found: true, ...result };
  }

  @Post('route/gpx')
  downloadGpx(
    @Body() body: { route: GeoJsonFeatureCollection; name?: string },
    @Res() res: Response,
  ) {
    const gpx = this.gpxService.toGpx(body.route, body.name ?? 'Trasa offroad');
    const filename = `offroad-${Date.now()}.gpx`;

    res.setHeader('Content-Type', 'application/gpx+xml');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(gpx);
  }

  @Get('chat/sessions')
  findAllSessions() {
    return this.chatService.findAllSessions();
  }

  @Post('chat/sessions')
  createSession() {
    return this.chatService.createSession();
  }

  @Delete('chat/sessions/:sessionId')
  deleteSession(@Param('sessionId') sessionId: string) {
    return this.chatService.deleteSession(sessionId);
  }

  @Get('chat/sessions/:sessionId/messages')
  findSessionMessages(@Param('sessionId') sessionId: string) {
    return this.chatService.findSessionMessages(sessionId);
  }

  @Delete('chat/sessions/:sessionId/route')
  clearSessionRoute(@Param('sessionId') sessionId: string) {
    return this.chatService.clearSessionRoute(sessionId);
  }

  @Post('chat/sessions/:sessionId/messages')
  streamMessage(
    @Param('sessionId') sessionId: string,
    @Body() body: ChatStreamBody,
    @Res() res: Response,
  ) {
    return this.chatService.streamMessage(sessionId, body, res);
  }

  private parseBbox(
    minLon: string,
    minLat: string,
    maxLon: string,
    maxLat: string,
  ): BboxQuery {
    const values = [minLon, minLat, maxLon, maxLat].map((v) => parseFloat(v));

    if (values.some((v) => isNaN(v))) {
      throw new BadRequestException(
        'Invalid bbox parameters: minLon, minLat, maxLon, maxLat must be numbers',
      );
    }

    return {
      minLon: values[0],
      minLat: values[1],
      maxLon: values[2],
      maxLat: values[3],
    };
  }
}
