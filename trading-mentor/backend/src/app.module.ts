import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AgentsModule } from './agents/agents.module';
import { AnalysisModule } from './analysis/analysis.controller';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.controller';
import { JwtAuthGuard } from './common/jwt-auth.guard';
import { APP_CONFIG, AppConfig } from './config/config';
import { DatabaseModule } from './db/database.module';
import { DisciplineModule } from './discipline/discipline.controller';
import { HealthModule } from './health/health.controller';
import { JournalModule } from './journal/journal.module';
import { MarketModule } from './market/market.controller';
import { PatternsModule } from './patterns/patterns.controller';
import { PluginsModule } from './plugins/integrations.controller';
import { PsychologyModule } from './psychology/psychology.controller';
import { RagModule } from './rag/rag.controller';
import { ReportsModule } from './reports/reports.controller';
import { SchedulerModule } from './scheduler/scheduler.module';
import { SettingsModule } from './settings/settings.module';

const schedulerEnabled = ['1', 'true', 'yes', 'on'].includes((process.env.ENABLE_SCHEDULER ?? '').toLowerCase());

@Module({
  imports: [
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => ({ throttlers: [{ ttl: 60_000, limit: 300 }], skipIf: () => c.throttleDisabled }),
    }),
    AuthModule,
    SettingsModule,
    MarketModule,
    JournalModule,
    AnalysisModule,
    DisciplineModule,
    PsychologyModule,
    PatternsModule,
    ReportsModule,
    RagModule,
    ChatModule,
    PluginsModule,
    AgentsModule,
    HealthModule,
    SchedulerModule.register(schedulerEnabled),
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
