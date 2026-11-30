import { pool } from '../db/pool.js';
import { config } from '../config.js';

export interface KnowledgeHit { chunk: string; source: string; score: number }

// Toutes les interpolations SQL viennent de ces deux variantes fixes.
async function search(table: 'knowledge' | 'channel_summaries', guild: string, channel: string | null, query: string, vector: string | null, k: number) {
  const scope = table === 'knowledge' ? '(channel_id IS NULL OR channel_id=$2)' : 'channel_id=$2';
  const columns = table === 'knowledge' ? 't.chunk, t.source' : "t.summary AS chunk, '' AS source";
  const { rows } = await pool.query<KnowledgeHit>(`
    WITH dense AS (
      SELECT id, row_number() OVER (ORDER BY embedding <=> $3::vector, id) AS rank
      FROM ${table} WHERE guild_id=$1 AND ${scope} AND $3::vector IS NOT NULL AND embedding IS NOT NULL
      ORDER BY embedding <=> $3::vector, id LIMIT $6
    ), sparse AS (
      SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC, id) AS rank
      FROM ${table}, websearch_to_tsquery('french',$4) q
      WHERE guild_id=$1 AND ${scope} AND tsv @@ q
      ORDER BY ts_rank_cd(tsv,q) DESC, id LIMIT $6
    ), ranks AS (SELECT * FROM dense UNION ALL SELECT * FROM sparse)
    SELECT ${columns}, sum(1.0/(60+r.rank))::float8 AS score FROM ranks r
      JOIN ${table} t ON t.id=r.id GROUP BY t.id ORDER BY score DESC,t.id LIMIT $5
  `, [guild, channel, vector, query, k, Math.max(20,k)]);
  return rows;
}

export function retrieveKnowledge(guild: string, channel: string | null, query: string, vector: string | null) {
  return search('knowledge', guild, channel, query, vector, config.ragTopK);
}

export async function retrieveSummaries(guild: string, channel: string | null, query: string, vector: string | null) {
  return (await search('channel_summaries', guild, channel, query, vector, 3)).map(r => r.chunk);
}
