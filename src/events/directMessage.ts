import { ChannelType, MessageType, type DMChannel, type Message, type PartialDMChannel } from 'discord.js';
import { buildDirectPrompt } from '../core/context.js';
import type { ChatMessage } from '../core/llm.js';
import { conversationReply, type HistoryLimit } from '../core/conversation.js';
import { privateContent } from '../core/privacy.js';
import { isKnownOwner } from '../discord/commandSync.js';
import { isSilenced, processSilence, silenceInstruction } from '../discord/silence.js';
import { manageProfile, memberProfile, profileCommand } from '../core/memberProfile.js';
import { fetchHistory, historyText } from '../discord/messageText.js';
import { startTyping } from '../discord/typing.js';

const inProgress = new Map<string, Promise<void>>();
const textMessage = (m: Message) => m.type === MessageType.Default || m.type === MessageType.Reply;

async function readDirectHistory(message: Message, channel: DMChannel | PartialDMChannel, botId: string, limit: HistoryLimit) {
  const anchor = message.type === MessageType.Reply && message.reference?.channelId === channel.id
    ? message.reference.messageId : undefined;
  const history = await fetchHistory(channel, message.id, anchor, limit);
  const eligible = [...(history?.values() ?? [])]
    .filter(m => m.channelId === channel.id && !m.guildId && !m.webhookId &&
      (m.author.id === message.author.id || m.author.id === botId) && BigInt(m.id) < BigInt(message.id))
    .map(m => ({ id: m.id, author: m.author, content: historyText(m, botId, anchor, true) }))
    .filter(m => m.content && !privateContent(m.content))
    .sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  const target = eligible.find(m => m.id === anchor);
  if (anchor && !target) return { stop: 'Je ne peux pas relire le message auquel tu réponds. Tu peux en citer le passage ici ?' } as const;
  const lastStart = Math.max(0, eligible.length - limit);
  const start = target ? Math.max(0, Math.min(eligible.indexOf(target) - Math.floor(limit / 2), lastStart)) : lastStart;
  const window = eligible.slice(start, start + limit);
  const recent: ChatMessage[] = window.map(m => ({ role: m.author.id === botId ? 'assistant' : 'user', content: m.content.slice(0, 800) }));
  const targetIndex = target ? window.indexOf(target) + 1 : undefined;
  return { recent, targetIndex, more: (history?.size ?? 0) >= limit && limit < 50 } as const;
}

async function respond(message: Message, channel: DMChannel | PartialDMChannel, botId: string) {
  const question = message.content.trim();
  let answer = 'Tu peux me décrire ce que tu m’as envoyé ? Ici je peux lire le texte.';
  const preferences = profileCommand(question);
  if (preferences) {
    answer = await manageProfile(preferences, null, message.author.id, message.author.displayName);
  } else if (privateContent(question)) {
    answer = 'Masque les coordonnées ou le secret dans ton message et renvoie-moi le reste.';
  } else if (question) {
    try {
      const speaker = privateContent(message.author.displayName) ? 'membre' : message.author.displayName;
      const profile = await memberProfile(null, message.author.id);
      const owner = isKnownOwner(message.client, message.author.id);
      const promptFor = (recent: ChatMessage[], targetIndex?: number) => buildDirectPrompt(speaker, recent, question, owner, targetIndex, profile);
      const first = await readDirectHistory(message, channel, botId, 10);
      if (first.stop !== undefined) answer = first.stop;
      else {
        answer = await conversationReply(promptFor(first.recent, first.targetIndex), {}, first.more ? async limit => {
          if (await isSilenced(message)) return { stop: '' };
          const page = await readDirectHistory(message, channel, botId, limit);
          if (page.stop !== undefined) return { stop: page.stop };
          if (await isSilenced(message)) return { stop: '' };
          return { messages: promptFor(page.recent, page.targetIndex), more: page.more };
        } : undefined);
      }
    } catch {
      console.warn('Génération de la réponse MP indisponible.');
      answer = 'J’ai un souci de connexion. Tu peux réessayer dans un instant ?';
    }
  }
  if (!answer || await isSilenced(message)) return;
  await message.reply({ content: answer, allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false });
  console.log('Réponse envoyée dans le MP d’origine.');
}

export async function onDirectMessage(message: Message): Promise<void> {
  const channel = message.channel;
  const botId = message.client.user?.id;
  if (!botId || message.guildId || channel?.type !== ChannelType.DM || !textMessage(message) ||
      message.author.bot || message.author.id === botId || message.webhookId || message.system) return;

  const instruction = silenceInstruction(message.content);
  if (instruction && await processSilence(message, instruction)) return;
  // Deux MP rapprochés reçoivent leurs réponses dans l’ordre d’arrivée.
  const previous = inProgress.get(channel.id) ?? Promise.resolve();
  const next = previous.then(async () => {
    if (await isSilenced(message)) return;
    const stopTyping = startTyping(channel);
    try {
      await respond(message, channel, botId);
    } finally {
      stopTyping();
    }
  }).catch(() => {
    console.warn('Impossible de répondre dans le MP d’origine.');
  });
  inProgress.set(channel.id, next);
  try {
    await next;
  } finally {
    if (inProgress.get(channel.id) === next) inProgress.delete(channel.id);
  }
}
