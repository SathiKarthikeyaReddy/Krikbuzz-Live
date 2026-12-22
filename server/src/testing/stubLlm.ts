import { LlmError, type Llm, type LlmRequest } from '../llm/types.js';

export type StubHandler = (request: LlmRequest) => string | Promise<string>;

/** A deterministic model for tests: replies come from `handler`, and every request is recorded. */
export class StubLlm implements Llm {
  readonly requests: LlmRequest[] = [];

  constructor(public handler: StubHandler = outage) {}

  async generate(request: LlmRequest): Promise<string> {
    this.requests.push(request);
    return this.handler(request);
  }
}

/** The default handler: the model is down. */
export function outage(): string {
  throw new LlmError('stub model is unavailable');
}
