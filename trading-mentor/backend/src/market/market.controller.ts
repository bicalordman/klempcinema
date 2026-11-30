import { Body, Controller, Delete, Get, Global, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators';
import { RagService } from '../rag/rag.service';
import { marketEventDocument } from '../rag/rag.documents';
import { MarketEventsService } from './market-events.service';
import { BadRequestException } from '@nestjs/common';

export class CreateEventDto {
  @IsIn(['economic', 'news']) kind!: 'economic' | 'news';
  @IsString() @MinLength(1) @MaxLength(300) title!: string;
  @IsIn(['low', 'medium', 'high']) impact!: 'low' | 'medium' | 'high';
  @Type(() => Date) @IsDate() eventTime!: Date;
  @IsOptional() @IsString() @MaxLength(8) currency?: string;
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
}

@Controller('market/events')
export class MarketController {
  constructor(
    private readonly events: MarketEventsService,
    private readonly rag: RagService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('kind') kind?: string) {
    const now = Date.now();
    const f = from ? new Date(from) : new Date(now - 7 * 86_400_000);
    const t = to ? new Date(to) : new Date(now + 14 * 86_400_000);
    if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) throw new BadRequestException('from/to musí být ISO čas');
    if (kind !== undefined && !['economic', 'news', 'tradingview'].includes(kind)) throw new BadRequestException('Neplatný kind');
    return this.events.list(user.id, f, t, kind);
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateEventDto) {
    const { event } = await this.events.create(user.id, {
      kind: dto.kind,
      title: dto.title,
      impact: dto.impact,
      eventTime: dto.eventTime,
      currency: dto.currency?.toUpperCase(),
      source: 'manual',
      body: dto.body,
    });
    await this.rag.indexDocument(marketEventDocument(user.id, event));
    return event;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.events.delete(user.id, id);
    await this.rag.deleteDocument(user.id, 'market_context', `event:${id}`);
  }
}

@Global()
@Module({ controllers: [MarketController], providers: [MarketEventsService], exports: [MarketEventsService] })
export class MarketModule {}
