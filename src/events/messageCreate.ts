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
import { reserveBotReply, renewBotReplies } from '../discord/botDialogue.js';
import { messageText } from '../discord/messageText.js';
import { BOT_NAME } from '../discord/identity.js';
import { beginHumanTurn } from '../discord/followUp.js';

// Anti-spam : limite les réponses par utilisateur
const cooldown = new Map<string, number>();
const COOLDOWN_MS = 5_000;

export async function onMessageCreate(message: Message): Promise<void> {
  let solicited = false;
  let stopTyping: (() => void) | undefined;
  let turn: ReturnType<typeof beginHumanTurn>;
  let following = false;
  const canContinue = () => !following || (turn?.active() && inAgents(message.channel));
  try {
    if (message.webhookId || message.system || message.author.id === message.client.user?.id) return;
    if (!message.inGuild()) {
      await onDirectMessage(message);
      return;
    }
    if (!message.guildId) return;

    const me = message.client.user?.id;
    if (!me) return;

    const automated = message.author.bot === true;
    const agents = inAgents(message.channel);
    if (automated && !agents) return;
    const mentioned = message.mentions.users.has(me) && mentionsBot(message.content, me);
    const repliedInChannel = message.type === MessageType.Reply && message.reference?.channelId === message.channelId;
    const repliedUser = message.mentions.repliedUser;
    let repliedToMe = repliedInChannel && repliedUser?.id === me;
    const inAnswerChannel = config.answerChannels.includes(message.channelId);

    const mentionToken = new RegExp(`<@!?${me}>`, 'g');
    const requestText = message.content.replace(mentionToken, '').trim();
    const input = automated ? messageText(message) : message.content;
    const question = input.replace(new RegExp(`^\\s*<@!?${me}>[\\s,:]*`), '').replace(mentionToken, BOT_NAME).trim();
    const action = requestedAction(requestText);
    if (!mentioned && (automated || (!inAnswerChannel && !action)) && repliedInChannel && !repliedUser && agents) {
      const mask = historyPermissions(message.channel);
      if (message.member?.permissionsIn(message.channel).has(mask) && message.guild.members.me?.permissionsIn(message.channel).has(mask)) {
        const ref = await message.fetchReference().catch(() => null);
        repliedToMe = ref?.channelId === message.channelId && ref.author.id === me;
      }
    }
    const addressed = mentioned || repliedToMe;
    if (automated && (!addressed || !question || action || requestText === '/optout' || profileCommand(question) || silenceInstruction(requestText))) return;
    const direct = addressed || inAnswerChannel || !!action;
    if (agents && !automated) {
      turn = beginHumanTurn(message, direct);
      if (!turn) return;
    } else if (!(mentioned || (agents && repliedToMe))) return;
    following = !addressed && !action && !!turn?.continuation;
    if (requestText === '/optout') {
      stopTyping = startTyping(message.channel);
      const stopped = await toggleOptOut(message.guildId, message.author.id);
      await message.reply(stopped ? 'Opt-out actif pour ton compte sur ce serveur.' : 'Opt-out levé pour ton compte.');
      return;
    }

    if (await isOptedOut(message.guildId, message.author.id)) return;
    if (await processSilence(message, silenceInstruction(requestText))) return;
    if (!canContinue()) return;
    if (automated) {
      if (!await reserveBotReply(message.channelId, message.id)) return;
    } else if (agents && addressed) {
      await renewBotReplies(message.channelId, message.id);
    }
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
        if (!canContinue()) return;
        const reply = await message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
        turn?.published(reply?.id);
      }
      return;
    }
    if (!automated) {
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
      if (!turn?.priorReply && Date.now() - last < COOLDOWN_MS) return;
      const started = Date.now();
      cooldown.set(key, started);
      setTimeout(() => { if (cooldown.get(key) === started) cooldown.delete(key); }, COOLDOWN_MS).unref();
    }
    stopTyping = startTyping(message.channel);

    // ─── 4. Nettoyage de la question ───────────────────────
    if (!question) {
      const reply = await message.reply(message.attachments?.size || message.stickers?.size
        ? 'Je vois la pièce jointe. Décris-la ou colle le passage qui t’intéresse.' : 'Ouais, je t’écoute.');
      turn?.published(reply?.id);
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
      isPaused: async () => !canContinue() || await isSilenced(message),
      owner: !automated && isKnownOwner(message.client, message.author.id),
      automated,
      question,
      canReadHistory: message.member?.permissionsIn(message.channel).has(required) ?? false,
      history: {
        channel: message.channel, before: message.id,
        botId: me,
        anchor: config.contextGuilds.includes(message.guildId) && repliedInChannel
          ? message.reference?.messageId : undefined,
        previousReply: following ? turn?.priorReply : undefined,
        canStillRead: () => !!message.member?.permissionsIn(message.channel).has(required) &&
          !!message.guild?.members.me?.permissionsIn(message.channel).has(required),
        botCanRead: bot?.permissionsIn(message.channel).has(required) ?? false,
      },
    });

    if (!answer || await isSilenced(message) || await isOptedOut(message.guildId, message.author.id)) return;
    if (!canContinue()) return;
    const reply = await message.reply({
      content: answer.slice(0, 1990), // limite Discord
      allowedMentions: { parse: [], repliedUser: false },
    });
    turn?.published(reply?.id);
  } catch (e) {
    console.error('Traitement du message indisponible.', e instanceof Error ? e.name : 'Erreur');
    if (!canContinue() || message.author.bot || !solicited || !message.guildId || await isSilenced(message).catch(() => true) ||
        await isOptedOut(message.guildId, message.author.id).catch(() => true)) return;
    await message
      .reply("Désolé, je n'ai pas pu répondre — réessaie dans un instant.")
      .catch(() => {});
  } finally {
    turn?.finish();
    stopTyping?.();
  }
}
