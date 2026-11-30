import { Injectable } from '@nestjs/common';
import { LongTermProfile } from '../psychology/psychology.engine';
import { PsychologyService } from '../psychology/psychology.service';
import { psychologyDocument } from '../rag/rag.documents';
import { RagService } from '../rag/rag.service';
import { Agent, AgentMeta } from './agent';

export interface PsychologyAgentInput {
  userId: string;
  /** Snapshot day to refresh. Ignored when rebuild is true. */
  date?: string;
  /** Recompute every snapshot and the profile from all trades. */
  rebuild?: boolean;
}

export interface PsychologyAgentOutput {
  profile: LongTermProfile | null;
  rebuilt: boolean;
}

@Injectable()
export class PsychologyAgent implements Agent<PsychologyAgentInput, PsychologyAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'psychology',
    responsibility:
      'Computes discipline, patience, impulsivity, consistency and risk-tolerance scores from recent trades, stores the daily snapshot, folds the long-term profile (EMA) and indexes the profile insights in RAG.',
    inputs: { date: 'optional YYYY-MM-DD snapshot day', rebuild: 'optional boolean, recompute all snapshots' },
    outputs: { profile: 'LongTermProfile (five scores, riskLabel, trend, insights) or null without trades', rebuilt: 'boolean' },
    http: ['POST /agents/psychology/run', 'POST /psychology/rebuild'],
  };

  constructor(
    private readonly psychology: PsychologyService,
    private readonly rag: RagService,
  ) {}

  async run(input: PsychologyAgentInput): Promise<PsychologyAgentOutput> {
    const rebuild = input.rebuild === true || !input.date;
    const profile = rebuild ? await this.psychology.rebuildAll(input.userId) : await this.psychology.refreshForDate(input.userId, input.date as string);
    if (profile) {
      await this.rag.indexDocument(psychologyDocument(input.userId, profile, new Date().toISOString().slice(0, 10)));
    } else {
      await this.rag.deleteDocument(input.userId, 'psychology', 'profile');
    }
    return { profile, rebuilt: rebuild };
  }
}
