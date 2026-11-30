import { Controller, Get, Global, Module, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { optionalIsoDate } from '../common/dto';
import { AgentRunner } from '../agents/agent-runner';
import { PatternAgent } from '../agents/pattern.agent';
import { PatternsService } from './patterns.service';

@Controller('patterns')
export class PatternsController {
  constructor(
    private readonly patterns: PatternsService,
    private readonly agent: PatternAgent,
    private readonly runner: AgentRunner,
  ) {}

  @Get()
  async get(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const f = optionalIsoDate(from, 'from');
    const t = optionalIsoDate(to, 'to');
    return this.patterns.discover(user.id, f && t ? f : undefined, f && t ? t : undefined);
  }

  @Post('refresh')
  refresh(@CurrentUser() user: AuthUser) {
    return this.runner.exec(this.agent, { userId: user.id });
  }
}

@Global()
@Module({ controllers: [PatternsController], providers: [PatternsService], exports: [PatternsService] })
export class PatternsModule {}
