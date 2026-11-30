import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators';
import { ChatGuard } from './chat.guard';
import { ChatService } from './chat.service';

export class AskDto {
  @IsString() @MinLength(1) @MaxLength(1000) message!: string;
  @IsOptional() @IsUUID() sessionId?: string;
}

@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post('messages')
  ask(@CurrentUser() user: AuthUser, @Body() dto: AskDto) {
    return this.chat.ask(user.id, dto.message, dto.sessionId);
  }

  @Get('sessions')
  sessions(@CurrentUser() user: AuthUser) {
    return this.chat.sessions(user.id);
  }

  @Get('sessions/:id/messages')
  messages(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.messages(user.id, id);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.chat.deleteSession(user.id, id);
  }
}

@Module({ controllers: [ChatController], providers: [ChatGuard, ChatService], exports: [ChatGuard, ChatService] })
export class ChatModule {}
