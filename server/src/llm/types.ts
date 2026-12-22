export interface LlmRequest {
  system: string;
  prompt: string;
  /** Ask for a JSON document as the reply. */
  json?: boolean;
  maxOutputTokens?: number;
  /** Overall deadline for the call, retries included. */
  timeoutMs?: number;
}

export interface Llm {
  generate(request: LlmRequest): Promise<string>;
}

/** The model could not give a usable answer (network, quota, timeout, blocked or malformed reply). */
export class LlmError extends Error {}
