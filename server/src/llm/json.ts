import type { z } from 'zod';
import { LlmError, type Llm, type LlmRequest } from './types.js';

/** Calls the model for a JSON reply and validates it; a malformed reply is an LlmError. */
export async function generateJson<S extends z.ZodType>(
  llm: Llm,
  request: Omit<LlmRequest, 'json'>,
  schema: S,
): Promise<z.output<S>> {
  const text = await llm.generate({ ...request, json: true });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmError('Model reply is not valid JSON');
  }
  const result = schema.safeParse(data);
  if (!result.success) throw new LlmError('Model reply does not match the expected shape');
  return result.data;
}
