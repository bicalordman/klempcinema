import { Controller, Get, Global, Module, NotFoundException, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { resolveRange } from '../common/query';
import { tradeDateOf } from '../common/time';
import { AgentRunner } from '../agents/agent-runner';
import { PsychologyAgent } from '../agents/psychology.agent';
import { SettingsService } from '../settings/settings.service';
import { PsychologyService } from './psychology.service';

@Controller('psychology')
export class PsychologyController {
  constructor(
    private readonly psychology: PsychologyService,
    private readonly settings: SettingsService,
    private readonly agent: PsychologyAgent,
    private readonly runner: AgentRunner,
  ) {}

  @Get('profile')
  async profile(@CurrentUser() user: AuthUser) {
    const p = await this.psychology.profile(user.id);
    if (!p) throw new NotFoundException('Psychologický profil zatím neexistuje, zapiš obchody.');
    return p;
  }

  @Get('snapshots')
  async snapshots(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const s = await this.settings.get(user.id);
    const r = resolveRange(from, to, tradeDateOf(new Date(), s.timezone), 90);
    return this.psychology.snapshots(user.id, r.from, r.to);
  }

  @Post('rebuild')
  rebuild(@CurrentUser() user: AuthUser) {
    return this.runner.exec(this.agent, { userId: user.id, rebuild: true });
  }
}

@Global()
@Module({ controllers: [PsychologyController], providers: [PsychologyService], exports: [PsychologyService] })
export class PsychologyModule {}
