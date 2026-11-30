import type { Message } from 'discord.js';
import { pool } from '../db/pool.js';
import { isApplicationOwner } from './commandSync.js';

export function isSilenced(message: Message) {
  return pool.query(
    'SELECT 1 FROM conversation_silences WHERE channel_id=$1 AND subject_id IN ($2,\'channel\') LIMIT 1',
    [message.channelId, message.author.id],
  ).then(result => result.rowCount === 1);
}

/** Les seules commandes de silence sont des phrases autonomes dans la conversation d’origine. */
export function silenceInstruction(question: string) {
  const words = question.normalize('NFC').toLowerCase().trim().replace(/^clawd[ ,:]+/u, '')
    .replace(/[.!?,\s]+$/u, '').replace(/[-’']/gu, ' ').replace(/\s+/gu, ' ');
  return /^(chut|tais toi|ferme la|tgl|dégage|laisse moi tranquille|ne me réponds plus|tu peux reparler|tu peux répondre|reparle|reprends)( dans ce salon| dans ce fil)?$/u.exec(words);
}

export async function processSilence(message: Message, match: RegExpExecArray | null): Promise<boolean> {
  if (!match) return isSilenced(message);
  const shared = !!match[2] && !!message.guildId;
  if (shared && !(await isApplicationOwner(message.client, message.author.id))) return true;
  const subject = shared ? 'channel' : message.author.id;
  if (['tu peux reparler','tu peux répondre','reparle','reprends'].includes(match[1]!)) {
    await pool.query('DELETE FROM conversation_silences WHERE channel_id=$1 AND subject_id=$2', [message.channelId, subject]);
    return isSilenced(message);
  }
  await pool.query('INSERT INTO conversation_silences (channel_id,subject_id,guild_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
    [message.channelId, subject, message.guildId ?? null]);
  return true;
}
