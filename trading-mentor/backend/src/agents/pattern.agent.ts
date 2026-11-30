import { Injectable } from '@nestjs/common';
import { DiscoveredPatterns } from '../patterns/pattern.engine';
import { PatternsService } from '../patterns/patterns.service';
import { RagService } from '../rag/rag.service';
import { Agent, AgentMeta } from './agent';

export interface PatternAgentInput {
  userId: string;
}

export interface PatternAgentOutput {
  patterns: DiscoveredPatterns;
  summary: string;
}

export function patternsSummaryText(p: DiscoveredPatterns): string {
  if (p.sampleSize === 0) return '';
  const parts = [`Vzory v obchodování (${p.sampleSize} uzavřených obchodů).`];
  const fmt = (label: string, list: { label: string; expectancy: number; trades: number }[]) =>
    list.length > 0 ? `${label}: ${list.map((b) => `${b.label} (průměr ${b.expectancy}, ${b.trades} obchodů)`).join('; ')}.` : '';
  parts.push(fmt('Nejlepší hodiny', p.hours.best), fmt('Nejslabší hodiny', p.hours.worst));
  parts.push(fmt('Nejlepší dny v týdnu', p.weekdays.best), fmt('Nejslabší dny v týdnu', p.weekdays.worst));
  parts.push(fmt('Nejlepší setupy', p.setups.best), fmt('Nejslabší setupy', p.setups.worst));
  parts.push(p.newsImpact.verdict, p.tradeCountImpact.verdict);
  return parts.filter(Boolean).join(' ');
}

@Injectable()
export class PatternAgent implements Agent<PatternAgentInput, PatternAgentOutput> {
  readonly meta: AgentMeta = {
    name: 'pattern',
    responsibility:
      'Discovers best/worst hours, weekdays and setups, the impact of news and of the trade count within a day; persists the insights and indexes a textual summary in RAG.',
    inputs: { userId: 'taken from the authenticated session' },
    outputs: { patterns: 'DiscoveredPatterns (hours, weekdays, setups, newsImpact, tradeCountImpact)', summary: 'Czech text summary' },
    http: ['POST /agents/pattern/run', 'GET /patterns'],
  };

  constructor(
    private readonly patterns: PatternsService,
    private readonly rag: RagService,
  ) {}

  async run(input: PatternAgentInput): Promise<PatternAgentOutput> {
    const patterns = await this.patterns.discoverAndStore(input.userId);
    const summary = patternsSummaryText(patterns);
    await this.rag.indexDocument({
      userId: input.userId,
      kind: 'summary',
      sourceId: 'patterns:latest',
      date: new Date().toISOString().slice(0, 10),
      text: summary,
    });
    return { patterns, summary };
  }
}
