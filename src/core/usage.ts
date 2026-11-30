import { pool } from '../db/pool.js';
import type { LlmUsage } from './llm.js';
import { readCacheTokens } from './llm.js';

export async function recordUsage(ctx: {
  guildId?: string | null;
  channelId?: string | null;
  userId?: string | null;
  model: string;
  usage: LlmUsage;
}) {
  const { hit, miss } = readCacheTokens(ctx.usage);
  try {
    await pool.query(
      `INSERT INTO llm_usage
         (guild_id, channel_id, user_id, model,
          prompt_tokens, completion_tokens, cache_hit_tokens, cache_miss_tokens)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        ctx.guildId ?? null, ctx.channelId ?? null, ctx.userId ?? null, ctx.model,
        ctx.usage.prompt_tokens ?? 0, ctx.usage.completion_tokens ?? 0, hit, miss,
      ],
    );
    console.log(
      `💰 in=${ctx.usage.prompt_tokens ?? 0} (cache ${hit}/${hit + miss}) out=${ctx.usage.completion_tokens ?? 0}`,
    );
  } catch (e) {
    console.error('recordUsage:', e);
  }
}

/** Stats de coût sur N jours (utilisable dans une commande admin). */
export async function usageStats(days = 7) {
  const { rows } = await pool.query(
    `SELECT
       COUNT(*)::int AS appels,
       COALESCE(SUM(prompt_tokens),0)::bigint AS tokens_entree,
       COALESCE(SUM(cache_hit_tokens),0)::bigint AS cache_hit,
       COALESCE(SUM(completion_tokens),0)::bigint AS tokens_sortie
     FROM llm_usage
     WHERE created_at > now() - make_interval(days => $1)`,
    [days],
  );
  return rows[0];
}
