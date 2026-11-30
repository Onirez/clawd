import { pool, guildWrite } from '../db/pool.js';
import { memoryRevision } from '../core/memory.js';
import { privateContent } from '../core/privacy.js';
import { embedBatch } from '../core/embed.js';
import { config } from '../config.js';

export function chunkText(text: string): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  const chunks: string[] = [];
  for (let start = 0; start < clean.length;) {
    let end = Math.min(start + config.chunkChars, clean.length);
    if (end < clean.length) {
      const part = clean.slice(start, end);
      const cut = Math.max(part.lastIndexOf('\n\n'), part.lastIndexOf('. ')) + 1;
      if (cut > Math.max(config.chunkChars / 2, config.chunkOverlap)) end = start + cut;
    }
    const chunk = clean.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end === clean.length) break;
    start = end - config.chunkOverlap;
  }
  return chunks;
}

export interface Passage { authorId: string; text: string }

export async function ingest(guildId: string, source: string, passages: Passage[], editor: string, channelId: string | null, atRevision?: string) {
  const revision = atRevision ?? await memoryRevision(guildId);
  if (atRevision !== undefined && await memoryRevision(guildId) !== revision) throw new Error('Import interrompu par un effacement.');
  const authors = [...new Set([editor, ...passages.map(p => p.authorId)])];
  const blocked = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM user_settings WHERE guild_id=$1 AND user_id=ANY($2) AND opted_out', [guildId, authors]);
  const excluded = new Set(blocked.rows.map(r => r.user_id));
  if (excluded.has(editor)) throw new Error('Import indisponible en opt-out.');
  const allowed = passages.filter(p => !excluded.has(p.authorId) && p.text.trim());
  const content = allowed.map(p => p.text).join('\n\n---\n\n').trim();
  if (content.length < 50) throw new RangeError('Il faut au moins 50 caractères de documentation utilisable.');
  if (privateContent(content) || privateContent(source)) throw new Error('Masque les coordonnées ou secrets avant cet import.');
  const chunks = chunkText(content);
  const vectors = await embedBatch(chunks);
  const contributors = [...new Set([editor, ...allowed.map(p => p.authorId)])];
  return guildWrite(guildId, async db => {
    if (await memoryRevision(guildId, db) !== revision) throw new Error('Mémoire modifiée pendant l’import. Relance la commande.');
    await db.query('DELETE FROM knowledge WHERE guild_id=$1 AND source=$2 AND channel_id IS NOT DISTINCT FROM $3',
      [guildId, source, channelId]);
    for (const [i, chunk] of chunks.entries()) {
      await db.query(`INSERT INTO knowledge (guild_id,source,chunk,embedding,channel_id,author_ids)
        VALUES ($1,$2,$3,$4::vector,$5,$6)`, [guildId,source,chunk,JSON.stringify(vectors[i]),channelId,contributors]);
    }
    return chunks.length;
  });
}
