import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ChatService } from './chat.service';
import type { ChatStreamBody } from './chat.types';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('sessions')
  findAllSessions() {
    return this.chatService.findAllSessions();
  }

  @Post('sessions')
  createSession() {
    return this.chatService.createSession();
  }

  @Delete('sessions/:sessionId')
  deleteSession(@Param('sessionId') sessionId: string) {
    return this.chatService.deleteSession(sessionId);
  }

  @Get('sessions/:sessionId/messages')
  findSessionMessages(@Param('sessionId') sessionId: string) {
    return this.chatService.findSessionMessages(sessionId);
  }

  @Post('sessions/:sessionId/messages')
  streamMessage(
    @Param('sessionId') sessionId: string,
    @Body() body: ChatStreamBody,
    @Res() res: Response,
  ) {
    return this.chatService.streamMessage(sessionId, body, res);
  }
}
