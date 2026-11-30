import { pool } from '../db/pool.js';
import { config } from '../config.js';

export async function runRetention() {
  const messages = await pool.query('DELETE FROM messages WHERE created_at < now() - make_interval(days => $1)', [config.retentionDays]);
  await pool.query("DELETE FROM member_profiles WHERE updated_at < now() - interval '180 days'");
  await pool.query("DELETE FROM user_facts WHERE created_at < now() - interval '180 days'");
  await pool.query("DELETE FROM channel_summaries WHERE created_at < now() - interval '180 days'");
  await pool.query("DELETE FROM llm_usage WHERE created_at < now() - interval '90 days'");
  console.log('Purge effectuée, messages expirés supprimés :', messages.rowCount);
}
