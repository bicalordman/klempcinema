import { Injectable } from '@nestjs/common';
import { DisciplineService } from '../discipline/discipline.service';
import { DayEvaluation } from '../discipline/discipline.engine';
import { disciplineSummaryDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { Agent, AgentMeta } from './agent';

export interface DisciplineAgentInput {
  userId: string;
  date: string;
}

export interface DisciplineAgentOutput {
  date: string;
  evaluation: DayEvaluation | null;
}

@Injectable()
export class DisciplineAgent implements Agent<DisciplineAgentInput, DisciplineAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'discipline',
    responsibility:
      'Evaluates one trading day against the discipline rules (max 3 trades/day, overtrading, revenge trading, plan violations), persists the daily score and events, flags over-limit trades and indexes a day summary in RAG.',
    inputs: { date: 'YYYY-MM-DD trading day (user timezone)' },
    outputs: { evaluation: 'DayEvaluation (tradeCount, limitReached, message, findings, score) or null when the day has no trades' },
    http: ['POST /agents/discipline/run', 'GET /discipline/status', 'POST /discipline/evaluate'],
  };

  constructor(
    private readonly discipline: DisciplineService,
    private readonly rag: RagService,
  ) {}

  async run(input: DisciplineAgentInput): Promise<DisciplineAgentOutput> {
    const evaluation = await this.discipline.evaluateAndStore(input.userId, input.date);
    if (evaluation) await this.rag.indexDocument(disciplineSummaryDocument(input.userId, evaluation));
    else await this.rag.deleteDocument(input.userId, 'summary', `discipline:${input.date}`);
    return { date: input.date, evaluation };
  }
}
