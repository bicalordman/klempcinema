import { BadRequestException, Body, Controller, Get, Global, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';
import { AuthUser, CurrentUser } from '../common/decorators';
import { requireIsoDate } from '../common/dto';
import { tradeDateOf } from '../common/time';
import { AgentRunner } from '../agents/agent-runner';
import { ReportingAgent } from '../agents/reporting.agent';
import { SettingsService } from '../settings/settings.service';
import { PeriodType } from './report.builder';
import { ReportsService } from './reports.service';

export class GenerateReportDto {
  @IsIn(['daily', 'weekly', 'monthly']) type!: PeriodType;
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsBoolean() notify?: boolean;
}

@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly agent: ReportingAgent,
    private readonly runner: AgentRunner,
    private readonly settings: SettingsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('type') type?: string) {
    if (type !== undefined && !['daily', 'weekly', 'monthly'].includes(type)) throw new BadRequestException('Neplatný typ reportu');
    return this.reports.list(user.id, type as PeriodType | undefined);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.get(user.id, id);
  }

  @Post('generate')
  async generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateReportDto) {
    const s = await this.settings.get(user.id);
    const date = requireIsoDate(dto.date ?? tradeDateOf(new Date(), s.timezone), 'date');
    return this.runner.exec(this.agent, { userId: user.id, type: dto.type, date, notify: dto.notify });
  }
}

@Global()
@Module({ controllers: [ReportsController], providers: [ReportsService], exports: [ReportsService] })
export class ReportsModule {}
