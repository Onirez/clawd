import { ChannelType, MessageFlags, PermissionFlagsBits, type TextBasedChannel } from 'discord.js';
import { pool } from '../db/pool.js';
import { privateContent } from '../core/privacy.js';
import { isProfileExchange } from '../core/memberProfile.js';
import { fetchHistory, hiddenProfileText, historyText } from '../discord/messageText.js';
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
  previousReply?: string;
  botId?: string;
  botCanRead: boolean;
  canStillRead?: () => boolean;
}

const excerptLimit = 800;

export async function readChannelContext(guildId: string, channelId: string, speakerId: string, request: HistoryRequest, limit: HistoryLimit = 10) {
  const { channel, before } = request;
  const anchor = request.anchor ?? request.previousReply;
  if (!channel || !('guildId' in channel) || channel.guildId !== guildId || channel.id !== channelId) {
    return { error: 'Le salon de la question est inaccessible.' } as const;
  }
  const page = await fetchHistory(channel, before, anchor, limit);
  if (!page) return { error: 'Je n’ai pas pu lire l’historique de ce salon. Vérifie mes permissions puis réessaie.' } as const;
  const eligible = [...page.values()].filter(m =>
    m.guildId === guildId && m.channelId === channelId && BigInt(m.id) < BigInt(before) &&
    !m.flags.has(MessageFlags.Ephemeral) && !privateContent(m.author.displayName),
  ).map(m => {
    const original = m.reference?.channelId === channelId && m.reference.messageId ? page.get(m.reference.messageId) : undefined;
    const replyAuthor = original?.guildId === guildId && original.channelId === channelId ? original.author.id : m.mentions?.repliedUser?.id;
    const fromClawd = m.author.id === request.botId && !m.webhookId;
    const ownProfile = fromClawd ? replyAuthor === speakerId : m.author.id === speakerId;
    const profileTarget = fromClawd && m.id === anchor && isProfileExchange(m.content, true);
    return { id: m.id, author: m.author, fromClawd, profileTarget, webhook: !!m.webhookId, replyAuthor,
      createdTimestamp: m.createdTimestamp, content: historyText(m, request.botId, anchor, ownProfile) };
  }).filter(m => m.content && !privateContent(m.content)).sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  // Une réponse Discord peut citer un membre exclu, même si son auteur participe.
  const ids = [...new Set(eligible.flatMap(m => [m.author.id, ...(m.replyAuthor ? [m.replyAuthor] : [])]))];
  const excluded = ids.length ? (await pool.query<{ user_id: string }>(
    'SELECT user_id FROM user_settings WHERE guild_id=$1 AND user_id=ANY($2::text[]) AND opted_out',
    [guildId, ids],
  )).rows : [];
  const skipped = new Set(excluded.map(row => row.user_id));
  // Un ancien texte du bot peut reprendre quelqu’un qui s’est depuis désinscrit.
  const lastErase = eligible.some(m => m.fromClawd) ? (await pool.query<{ erased_at: Date }>(
    'SELECT erased_at FROM memory_revisions WHERE guild_id=$1', [guildId])).rows[0]?.erased_at.getTime() ?? 0 : 0;
  const usable = eligible.filter(m => !skipped.has(m.author.id) &&
    !(m.replyAuthor && skipped.has(m.replyAuthor)) && (!m.fromClawd || m.profileTarget || m.createdTimestamp > lastErase));
  if (request.anchor && !usable.some(m => m.id === request.anchor)) {
    return { error: page.has(request.anchor) ? 'Je ne peux pas reprendre cet extrait avec les réglages de confidentialité du salon. Tu peux citer un autre message.'
      : 'Je ne retrouve pas le message cité dans ce salon. Tu peux coller le passage ou citer un autre message.' } as const;
  }
  const lastStart = Math.max(0, usable.length - limit);
  const targetIndex = usable.findIndex(m => m.id === anchor);
  const offset = targetIndex >= 0 ? Math.max(0, Math.min(targetIndex - Math.floor(limit / 2), lastStart)) : lastStart;
  return { more: page.size >= limit && limit < 50, messages: usable.slice(offset, offset + limit).map(m => ({
    author_name: m.fromClawd ? 'Clawd' : m.author.displayName, content: m.profileTarget && m.createdTimestamp <= lastErase ? hiddenProfileText : m.content.slice(0, excerptLimit),
    ...(m.author.id === speakerId && { de_interlocuteur: true }),
    ...(m.fromClawd && { de_clawd: true }), ...(m.author.bot && !m.fromClawd && !m.webhook && { auteur_bot: true }),
    ...(m.webhook && { webhook: true }), ...(m.id === anchor && { cible: true }),
  })) } as const;
}
