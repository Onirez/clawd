import { ChannelType, MessageFlags, MessageType, PermissionFlagsBits, type TextBasedChannel } from 'discord.js';
import { pool } from '../db/pool.js';
import { privateContent } from '../core/privacy.js';
import { isProfileExchange } from '../core/memberProfile.js';
import type { HistoryLimit } from '../core/conversation.js';

export const historyPermissions = (channel: TextBasedChannel | null) => {
  const base = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.ReadMessageHistory;
  return channel?.type === ChannelType.GuildVoice || channel?.type === ChannelType.GuildStageVoice
    ? base | PermissionFlagsBits.Connect : base;
};

export interface HistoryRequest {
  channel: TextBasedChannel | null;
  before: string;
  anchor?: string;
  botId?: string;
  botCanRead: boolean;
  canStillRead?: () => boolean;
}

const excerptLimit = 800;

export async function readChannelContext(guildId: string, channelId: string, speakerId: string, request: HistoryRequest, limit: HistoryLimit = 10) {
  const { channel, before, anchor } = request;
  if (!channel || !('guildId' in channel) || channel.guildId !== guildId || channel.id !== channelId) {
    return { error: 'Le salon de la question est inaccessible.' } as const;
  }
  const page = await channel.messages.fetch({ ...(anchor ? { around: anchor } : { before }), limit, cache: false })
    .catch(() => null);
  if (!page) return { error: 'Je n’ai pas pu lire l’historique de ce salon. Vérifie mes permissions puis réessaie.' } as const;
  const eligible = [...page.values()].filter(m =>
    m.guildId === guildId && m.channelId === channelId && BigInt(m.id) < BigInt(before) &&
    (m.type === MessageType.Default || m.type === MessageType.Reply) && (!m.author.bot || m.author.id === request.botId) &&
    !m.webhookId && !m.flags.has(MessageFlags.Ephemeral) && m.content.trim() &&
    !isProfileExchange(m.content, m.author.id === request.botId, request.botId) &&
    !privateContent(m.content) && !privateContent(m.author.displayName),
  ).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  // Une réponse Discord peut citer un membre exclu, même si son auteur participe.
  const ids = [...new Set(eligible.flatMap(m => [m.author.id, ...(m.mentions?.repliedUser ? [m.mentions.repliedUser.id] : [])]))];
  const excluded = ids.length ? (await pool.query<{ user_id: string }>(
    'SELECT user_id FROM user_settings WHERE guild_id=$1 AND user_id=ANY($2::text[]) AND opted_out',
    [guildId, ids],
  )).rows : [];
  const skipped = new Set(excluded.map(row => row.user_id));
  // Un ancien texte du bot peut reprendre quelqu’un qui s’est depuis désinscrit.
  const lastErase = eligible.some(m => m.author.bot) ? (await pool.query<{ erased_at: Date }>(
    'SELECT erased_at FROM memory_revisions WHERE guild_id=$1', [guildId])).rows[0]?.erased_at.getTime() ?? 0 : 0;
  const usable = eligible.filter(m => !skipped.has(m.author.id) &&
    !(m.mentions?.repliedUser && skipped.has(m.mentions.repliedUser.id)) && (!m.author.bot || m.createdTimestamp > lastErase));
  if (anchor && !usable.some(m => m.id === anchor)) {
    return { error: 'Ce message ne fournit pas de texte accessible. Choisis un autre message de ce salon.' } as const;
  }
  const lastStart = Math.max(0, usable.length - limit);
  const centered = usable.findIndex(m => m.id === anchor) - Math.floor(limit / 2);
  const offset = anchor ? Math.max(0, Math.min(centered, lastStart)) : lastStart;
  return { more: page.size >= limit && limit < 50, messages: usable.slice(offset, offset + limit).map(m => ({
    author_name: m.author.bot ? 'Clawd' : m.author.displayName, content: m.content.slice(0, excerptLimit),
    ...(m.author.id === speakerId && { de_interlocuteur: true }),
    ...(m.author.bot && { de_clawd: true }), ...(m.id === anchor && { cible: true }),
  })) } as const;
}
