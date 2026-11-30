import { MessageType, type Message } from 'discord.js';
import { config } from '../config.js';
import { isOptedOut, rememberMessage, toggleOptOut } from '../core/memory.js';
import { answerQuestion } from '../services/answer.js';
import { historyPermissions } from '../services/channelContext.js';
import { inAgents, mentionsBot } from '../discord/scope.js';
import { requestedAction, proposeAction } from '../discord/actionPlan.js';
import { onDirectMessage } from './directMessage.js';
import { manageProfile, profileCommand } from '../core/memberProfile.js';
import { startTyping } from '../discord/typing.js';
import { isKnownOwner } from '../discord/commandSync.js';
import { isSilenced, processSilence, silenceInstruction } from '../discord/silence.js';
import { BOT_NAME } from '../discord/identity.js';

// Anti-spam : limite les réponses par utilisateur
const cooldown = new Map<string, number>();
const COOLDOWN_MS = 5_000;

export async function onMessageCreate(message: Message): Promise<void> {
  let solicited = false;
  let stopTyping: (() => void) | undefined;
  try {
    if (message.author.bot || message.webhookId || message.system) return;
    if (!message.inGuild()) {
      await onDirectMessage(message);
      return;
    }
    if (!message.guildId) return;

    const me = message.client.user?.id;
    if (!me) return;

    const mentioned = message.mentions.users.has(me) && mentionsBot(message.content, me);
    const repliedInChannel = message.type === MessageType.Reply && message.reference?.channelId === message.channelId;
    const repliedUser = message.mentions.repliedUser;
    let repliedToMe = repliedInChannel && repliedUser?.id === me;
    const inAnswerChannel = config.answerChannels.includes(message.channelId);

    const mentionToken = new RegExp(`<@!?${me}>`, 'g');
    const requestText = message.content.replace(mentionToken, '').trim();
    const question = message.content.replace(new RegExp(`^\\s*<@!?${me}>[\\s,:]*`), '').replace(mentionToken, BOT_NAME).trim();
    const action = requestedAction(requestText);
    if (!mentioned && !inAnswerChannel && !action && repliedInChannel && !repliedUser && inAgents(message.channel)) {
      const mask = historyPermissions(message.channel);
      if (message.member?.permissionsIn(message.channel).has(mask) && message.guild.members.me?.permissionsIn(message.channel).has(mask)) {
        const ref = await message.fetchReference().catch(() => null);
        repliedToMe = ref?.channelId === message.channelId && ref.author.id === me;
      }
    }
    if (!mentioned && !(inAgents(message.channel) && (repliedToMe || inAnswerChannel || action))) return;
    if (requestText === '/optout') {
      stopTyping = startTyping(message.channel);
      const stopped = await toggleOptOut(message.guildId, message.author.id);
      await message.reply(stopped ? 'Opt-out actif pour ton compte sur ce serveur.' : 'Opt-out levé pour ton compte.');
      return;
    }

    if (await isOptedOut(message.guildId, message.author.id)) return;
    if (await processSilence(message, silenceInstruction(requestText))) return;
    solicited = true;
    if (action) {
      stopTyping = startTyping(message.channel);
      await proposeAction(message, action, mentioned);
      return;
    }
    const preferences = profileCommand(question);
    if (preferences) {
      stopTyping = startTyping(message.channel);
      const content = await manageProfile(preferences, message.guildId, message.author.id, message.author.displayName);
      if (content && !await isSilenced(message) && !await isOptedOut(message.guildId, message.author.id)) {
        await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
      }
      return;
    }
    await rememberMessage({
      guildId: message.guildId,
      channelId: message.channelId,
      messageId: message.id,
      authorId: message.author.id,
      authorName: message.author.displayName,
      content: message.content,
      replyTo: message.reference?.messageId ?? null,
    }).catch(() => console.warn('Enregistrement du message indisponible.'));

    // ─── 3. Anti-spam ──────────────────────────────────────
    const key = `${message.guildId}:${message.author.id}`;
    const last = cooldown.get(key) ?? 0;
    if (Date.now() - last < COOLDOWN_MS) return;
    cooldown.set(key, Date.now());
    setTimeout(() => cooldown.delete(key), COOLDOWN_MS).unref();
    stopTyping = startTyping(message.channel);

    // ─── 4. Nettoyage de la question ───────────────────────
    if (!question) {
      await message.reply(message.attachments?.size || message.stickers?.size
        ? 'Je vois la pièce jointe. Décris-la ou colle le passage qui t’intéresse.' : 'Ouais, je t’écoute.');
      return;
    }

    // ─── 5. Réponse ────────────────────────────────────────
    const required = historyPermissions(message.channel);
    const bot = message.guild?.members.me;
    const answer = await answerQuestion({
      guildId: message.guildId,
      channelId: message.channelId,
      userId: message.author.id,
      displayName: message.author.displayName,
      isPaused: () => isSilenced(message),
      owner: isKnownOwner(message.client, message.author.id),
      question,
      canReadHistory: message.member?.permissionsIn(message.channel).has(required) ?? false,
      history: {
        channel: message.channel, before: message.id,
        botId: me,
        anchor: config.contextGuilds.includes(message.guildId) && repliedInChannel && (!repliedUser?.bot || repliedToMe)
          ? message.reference?.messageId : undefined,
        canStillRead: () => !!message.member?.permissionsIn(message.channel).has(required) &&
          !!message.guild?.members.me?.permissionsIn(message.channel).has(required),
        botCanRead: bot?.permissionsIn(message.channel).has(required) ?? false,
      },
    });

    if (!answer || await isSilenced(message) || await isOptedOut(message.guildId, message.author.id)) return;
    await message.reply({
      content: answer.slice(0, 1990), // limite Discord
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (e) {
    console.error('Traitement du message indisponible.', e instanceof Error ? e.name : 'Erreur');
    if (!solicited || !message.guildId || await isSilenced(message).catch(() => true) ||
        await isOptedOut(message.guildId, message.author.id).catch(() => true)) return;
    await message
      .reply("Désolé, je n'ai pas pu répondre — réessaie dans un instant.")
      .catch(() => {});
  } finally {
    stopTyping?.();
  }
}
