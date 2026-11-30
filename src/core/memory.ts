import type { PoolClient } from 'pg';
import { pool, guildWrite } from '../db/pool.js';
import { config } from '../config.js';
import { privateContent } from './privacy.js';

export async function memoryRevision(guildId: string, db: Pick<PoolClient, 'query'> = pool): Promise<string> {
  const { rows } = await db.query('SELECT revision FROM memory_revisions WHERE guild_id=$1', [guildId]);
  return rows[0]?.revision ?? '0';
}

export async function isOptedOut(guildId: string, userId: string, db: Pick<PoolClient, 'query'> = pool) {
  const { rows } = await db.query('SELECT opted_out FROM user_settings WHERE guild_id=$1 AND user_id=$2', [guildId, userId]);
  return rows[0]?.opted_out === true;
}

export async function rememberMessage(m: {
  guildId: string; channelId: string; messageId: string;
  authorId: string; authorName: string; content: string; replyTo?: string | null;
}) {
  if (!m.content.trim() || privateContent(m.content) || privateContent(m.authorName)) return;
  await guildWrite(m.guildId, async db => {
    if (await isOptedOut(m.guildId, m.authorId, db)) return;
    await db.query(
      `INSERT INTO messages (guild_id, channel_id, message_id, author_id, author_name, content, reply_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (message_id) DO NOTHING`,
      [m.guildId, m.channelId, m.messageId, m.authorId, m.authorName, m.content.slice(0, 4000), m.replyTo ?? null]);
  });
}

export async function recentMessages(guildId: string, channelId: string, speakerId: string, limit = config.channelBufferSize) {
  const { rows } = await pool.query<{ author_name: string; content: string; de_interlocuteur: boolean }>(
    'SELECT author_name, content, author_id=$3 AS de_interlocuteur FROM messages WHERE guild_id=$1 AND channel_id=$2 ORDER BY id DESC LIMIT $4',
    [guildId, channelId, speakerId, limit]);
  return rows.reverse();
}

async function erase(db: PoolClient, guildId: string, userId: string) {
  const keys = [guildId, userId];
  await db.query(`INSERT INTO memory_revisions (guild_id,revision) VALUES ($1,1)
    ON CONFLICT (guild_id) DO UPDATE SET revision=memory_revisions.revision+1, erased_at=now()`, [guildId]);
  const messages = await db.query('DELETE FROM messages WHERE guild_id=$1 AND author_id=$2', keys);
  await db.query('DELETE FROM member_profiles WHERE scope_id=$1 AND user_id=$2', keys);
  const facts = await db.query('DELETE FROM user_facts WHERE guild_id=$1 AND user_id=$2', keys);
  await db.query('DELETE FROM channel_summaries WHERE guild_id=$1 AND $2=ANY(author_ids)', keys);
  await db.query('DELETE FROM knowledge WHERE guild_id=$1 AND $2=ANY(author_ids)', keys);
  await db.query('DELETE FROM llm_usage WHERE guild_id=$1 AND user_id=$2', keys);
  await db.query('DELETE FROM conversation_silences WHERE guild_id=$1 AND subject_id=$2', keys);
  return { messages: messages.rowCount ?? 0, facts: facts.rowCount ?? 0 };
}

export function deleteUserData(guildId: string, userId: string) {
  return guildWrite(guildId, db => erase(db, guildId, userId));
}

export function toggleOptOut(guildId: string, userId: string) {
  return guildWrite(guildId, async db => {
    if (await isOptedOut(guildId, userId, db)) {
      await db.query('DELETE FROM user_settings WHERE guild_id=$1 AND user_id=$2', [guildId, userId]);
      return false;
    }
    await db.query(`INSERT INTO user_settings (guild_id,user_id,opted_out) VALUES ($1,$2,true)
      ON CONFLICT (guild_id,user_id) DO UPDATE SET opted_out=true, updated_at=now()`, [guildId, userId]);
    await erase(db, guildId, userId);
    return true;
  });
}
