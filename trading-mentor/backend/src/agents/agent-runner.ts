import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { Agent } from './agent';

@Injectable()
export class AgentRunner {
  constructor(private readonly db: DatabaseService) {}

  /** Runs an agent and records the execution (input, output or error) in agent_runs. */
  async exec<I extends { userId: string }, O>(agent: Agent<I, O>, input: I): Promise<O> {
    const started = await this.db.one<{ id: string }>(
      `INSERT INTO agent_runs (user_id, agent, status, input) VALUES ($1,$2,'running',$3) RETURNING id`,
      [input.userId, agent.meta.name, JSON.stringify(this.redact(input))],
    );
    const id = (started as { id: string }).id;
    try {
      const output = await agent.run(input);
      await this.db.query(`UPDATE agent_runs SET status = 'succeeded', output = $2, finished_at = now() WHERE id = $1`, [id, JSON.stringify(output)]);
      return output;
    } catch (err) {
      await this.db.query(`UPDATE agent_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`, [id, (err as Error).message.slice(0, 1000)]);
      throw err;
    }
  }

  /** Large free-text payloads (CSV content) are not copied into the audit log. */
  private redact(input: Record<string, unknown>): Record<string, unknown> {
    const copy: Record<string, unknown> = { ...input };
    if (typeof copy.content === 'string') copy.content = `[${(copy.content as string).length} chars]`;
    return copy;
  }

  async recent(userId: string, limit = 30) {
    const rows = await this.db.query(
      `SELECT id, agent, status, error, started_at, finished_at FROM agent_runs WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2`,
      [userId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      agent: r.agent,
      status: r.status,
      error: r.error,
      startedAt: (r.started_at as Date).toISOString(),
      finishedAt: r.finished_at ? (r.finished_at as Date).toISOString() : null,
    }));
  }
}
