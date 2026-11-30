import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { optionalIsoDate, requireIsoDate } from '../common/dto';
import { AgentRunner } from '../agents/agent-runner';
import { JournalAgent } from '../agents/journal.agent';
import { RagService } from '../rag/rag.service';
import { JournalService } from './journal.service';
import { CreateTradeDto, ImportTradesDto, UpdateTradeDto, UpsertJournalEntryDto } from './journal.dto';
import { tradeToJson } from './trade.mapper';

function boundedInt(value: string | undefined, fallback: number, min: number, max: number, field: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`${field} musí být celé číslo ${min}–${max}`);
  return n;
}

@Controller('journal')
export class JournalController {
  constructor(
    private readonly journal: JournalService,
    private readonly agent: JournalAgent,
    private readonly runner: AgentRunner,
    private readonly rag: RagService,
  ) {}

  @Post('trades')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateTradeDto) {
    const { acknowledgeOverLimit, ...trade } = dto;
    const out = await this.runner.exec(this.agent, { action: 'record', userId: user.id, trade, acknowledgeOverLimit });
    if (out.action !== 'record') throw new BadRequestException();
    return { ...out, trade: tradeToJson(out.trade) };
  }

  @Get('trades')
  async list(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('instrument') instrument?: string,
    @Query('setup') setup?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const res = await this.journal.list(user.id, {
      from: optionalIsoDate(from, 'from'),
      to: optionalIsoDate(to, 'to'),
      instrument: instrument?.slice(0, 32),
      setup: setup?.slice(0, 64),
      limit: boundedInt(limit, 50, 1, 200, 'limit'),
      offset: boundedInt(offset, 0, 0, 1_000_000, 'offset'),
    });
    return { total: res.total, items: res.items.map(tradeToJson) };
  }

  @Get('trades/:id')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { trade, review } = await this.agent.getTradeOutcome(user.id, id);
    return { trade: tradeToJson(trade), review };
  }

  @Patch('trades/:id')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTradeDto) {
    const out = await this.runner.exec(this.agent, { action: 'update', userId: user.id, tradeId: id, patch: dto });
    if (out.action !== 'update') throw new BadRequestException();
    return { ...out, trade: tradeToJson(out.trade) };
  }

  @Delete('trades/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.runner.exec(this.agent, { action: 'delete', userId: user.id, tradeId: id });
  }

  @Post('import')
  importTrades(@CurrentUser() user: AuthUser, @Body() dto: ImportTradesDto) {
    return this.runner.exec(this.agent, { action: 'import', userId: user.id, pluginId: dto.plugin, content: dto.content });
  }

  @Get('entries')
  entries(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.journal.listEntries(user.id, optionalIsoDate(from, 'from'), optionalIsoDate(to, 'to'));
  }

  @Get('entries/:date')
  async entry(@CurrentUser() user: AuthUser, @Param('date') date: string) {
    return (await this.journal.getEntry(user.id, requireIsoDate(date, 'date'))) ?? null;
  }

  @Put('entries/:date')
  async saveEntry(@CurrentUser() user: AuthUser, @Param('date') date: string, @Body() dto: UpsertJournalEntryDto) {
    const out = await this.runner.exec(this.agent, { action: 'entry', userId: user.id, date: requireIsoDate(date, 'date'), entry: dto });
    if (out.action !== 'entry') throw new BadRequestException();
    return out.entry;
  }

  @Delete('entries/:date')
  async deleteEntry(@CurrentUser() user: AuthUser, @Param('date') date: string) {
    const day = requireIsoDate(date, 'date');
    await this.journal.deleteEntry(user.id, day);
    await this.rag.deleteDocument(user.id, 'journal', `entry:${day}`);
    return { deleted: true };
  }
}
