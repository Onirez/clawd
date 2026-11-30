import { config } from '../config.js';
import { fetchWithRetry } from '../lib/http.js';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export interface LlmUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  [k: string]: unknown;
}

export interface CompletionResult {
  text: string;
  usage: LlmUsage;
}

interface CompleteOptions {
  maxTokens?: number;
  temperature?: number;
  json?: boolean;
}

export async function complete(
  messages: ChatMessage[],
  opts: CompleteOptions = {},
): Promise<CompletionResult> {
  const body: Record<string, unknown> = {
    model: config.genModel,
    messages,
    max_tokens: opts.maxTokens ?? config.maxOutputTokens,
    temperature: opts.temperature ?? 0.6,
    reasoning: { enabled: false },
    stream: false,
  };
  if (config.genProvider) body.provider = { only: [config.genProvider] };
  if (opts.json) body.response_format = { type: 'json_object' };

  const res = await fetchWithRetry(`${config.openRouterBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.openRouterKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);

  const data = (await res.json()) as {
    choices: { message: { content: string } }[];
    usage: LlmUsage;
  };

  return { text: data.choices[0]?.message.content ?? '', usage: data.usage ?? {} };
}

/** Appel en mode JSON strict, avec parsing sécurisé. */
export async function completeJson<T>(
  messages: ChatMessage[],
  opts: CompleteOptions = {},
): Promise<{ data: T; usage: LlmUsage }> {
  const { text, usage } = await complete(messages, { ...opts, json: true, temperature: 0.1 });
  try {
    return { data: JSON.parse(text) as T, usage };
  } catch {
    throw new Error('Réponse JSON invalide d’OpenRouter.');
  }
}

/** Extrait les compteurs de cache, quelle que soit la forme renvoyée. */
export function readCacheTokens(u: LlmUsage) {
  const hit = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0;
  const miss = u.prompt_cache_miss_tokens ?? Math.max((u.prompt_tokens ?? 0) - hit, 0);
  return { hit, miss };
}
