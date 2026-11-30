import { Controller, Get, Module, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { resolveRange } from '../common/query';
import { tradeDateOf } from '../common/time';
import { SettingsService } from '../settings/settings.service';
import { AnalysisService } from './analysis.service';

@Controller('analysis')
export class AnalysisController {
  constructor(
    private readonly analysis: AnalysisService,
    private readonly settings: SettingsService,
  ) {}

  @Get('overview')
  async overview(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const s = await this.settings.get(user.id);
    const range = resolveRange(from, to, tradeDateOf(new Date(), s.timezone));
    return this.analysis.overview(user.id, range.from, range.to);
  }
}

@Module({ controllers: [AnalysisController], providers: [AnalysisService], exports: [AnalysisService] })
export class AnalysisModule {}
