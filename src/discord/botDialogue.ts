import { pool } from '../db/pool.js';

// Une réservation précède toute génération. Les trois tours sont partagés entre tous les bots du salon.
export async function reserveBotReply(channelId: string, messageId: string) {
  const result = await pool.query(
    'INSERT INTO bot_dialogues (channel_id,replies,last_message_id) VALUES ($1,1,$2) ' +
    'ON CONFLICT (channel_id) DO UPDATE SET replies=bot_dialogues.replies+1,last_message_id=EXCLUDED.last_message_id ' +
    'WHERE bot_dialogues.replies<3 AND bot_dialogues.last_message_id<EXCLUDED.last_message_id RETURNING replies',
    [channelId, messageId]);
  return result.rowCount === 1;
}

export async function renewBotReplies(channelId: string, messageId: string) {
  await pool.query('UPDATE bot_dialogues SET replies=0,last_message_id=$2 WHERE channel_id=$1 AND last_message_id<$2',
    [channelId, messageId]);
}
