import { Body, Controller, Get, Module, Post, Query, Global } from '@nestjs/common';
import { IsString } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators';
import { requireIsoDate } from '../common/dto';
import { resolveRange } from '../common/query';
import { tradeDateOf } from '../common/time';
import { AgentRunner } from '../agents/agent-runner';
import { DisciplineAgent } from '../agents/discipline.agent';
import { SettingsService } from '../settings/settings.service';
import { DisciplineService } from './discipline.service';

export class EvaluateDto {
  @IsString() date!: string;
}

@Controller('discipline')
export class DisciplineController {
  constructor(
    private readonly discipline: DisciplineService,
    private readonly settings: SettingsService,
    private readonly agent: DisciplineAgent,
    private readonly runner: AgentRunner,
  ) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser, @Query('date') date?: string) {
    return this.discipline.status(user.id, date === undefined ? undefined : requireIsoDate(date, 'date'));
  }

  private async range(user: AuthUser, from?: string, to?: string) {
    const s = await this.settings.get(user.id);
    return resolveRange(from, to, tradeDateOf(new Date(), s.timezone));
  }

  @Get('daily')
  async daily(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const r = await this.range(user, from, to);
    return this.discipline.days(user.id, r.from, r.to);
  }

  @Get('events')
  async events(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const r = await this.range(user, from, to);
    return this.discipline.events(user.id, r.from, r.to);
  }

  @Get('summary')
  async summary(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const r = await this.range(user, from, to);
    return this.discipline.summary(user.id, r.from, r.to);
  }

  @Post('evaluate')
  evaluate(@CurrentUser() user: AuthUser, @Body() dto: EvaluateDto) {
    return this.runner.exec(this.agent, { userId: user.id, date: requireIsoDate(dto.date, 'date') });
  }
}

@Global()
@Module({ controllers: [DisciplineController], providers: [DisciplineService], exports: [DisciplineService] })
export class DisciplineModule {}
