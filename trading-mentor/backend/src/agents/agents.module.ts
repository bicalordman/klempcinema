import { Global, Module } from '@nestjs/common';
import { AgentRunner } from './agent-runner';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { DisciplineAgent } from './discipline.agent';
import { JournalAgent } from './journal.agent';
import { MorningAgent } from './morning.agent';
import { NewsAgent } from './news.agent';
import { PatternAgent } from './pattern.agent';
import { PsychologyAgent } from './psychology.agent';
import { ReportingAgent } from './reporting.agent';

@Global()
@Module({
  controllers: [AgentsController],
  providers: [AgentRunner, AgentsService, DisciplineAgent, JournalAgent, MorningAgent, NewsAgent, PatternAgent, PsychologyAgent, ReportingAgent],
  exports: [AgentRunner, AgentsService, DisciplineAgent, JournalAgent, MorningAgent, NewsAgent, PatternAgent, PsychologyAgent, ReportingAgent],
})
export class AgentsModule {}
