export interface AgentMeta {
  name: string;
  responsibility: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  /** HTTP routes through which the agent is reachable. */
  http: string[];
}

export interface Agent<I, O> {
  readonly meta: AgentMeta;
  run(input: I): Promise<O>;
}
