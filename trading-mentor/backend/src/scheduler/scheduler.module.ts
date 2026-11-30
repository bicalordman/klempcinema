import { DynamicModule, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { SchedulerService } from './scheduler.service';

@Module({})
export class SchedulerModule {
  /** Cron registration only happens when ENABLE_SCHEDULER is truthy; the service itself is always available for tests. */
  static register(enabled: boolean): DynamicModule {
    return {
      module: SchedulerModule,
      imports: enabled ? [ScheduleModule.forRoot()] : [],
      providers: [SchedulerService],
      exports: [SchedulerService],
    };
  }
}
