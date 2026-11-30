import { config } from '../config.js';
import { conversationReply } from '../core/conversation.js';
import { privateContent } from '../core/privacy.js';
import { embed } from '../core/embed.js';
import { memberProfile } from '../core/memberProfile.js';
import { buildPrompt } from '../core/context.js';
import { isOptedOut, memoryRevision, recentMessages } from '../core/memory.js';
import { retrieveKnowledge, retrieveSummaries } from '../rag/retrieve.js';
import { readChannelContext, type HistoryRequest } from './channelContext.js';

export interface AnswerInput {
  guildId: string;
  channelId: string;
  userId: string;
  displayName: string;
  question: string;
  canReadHistory: boolean;
  history?: HistoryRequest;
  owner?: boolean;
  automated?: boolean;
  isPaused?: () => Promise<boolean>;
}

export async function answerQuestion(input: AnswerInput): Promise<string> {
  const { guildId, channelId, userId, question } = input;
  const revision = await memoryRevision(guildId);
  if (await isOptedOut(guildId, userId)) return 'Ton opt-out est actif.';
  if (privateContent(question)) return 'Il y a une info perso ou un secret dans ton message. Masque-le et renvoie-moi le reste.';
  const live = config.contextGuilds.includes(guildId);
  const request = input.history;
  const canRead = input.canReadHistory && (!live || request?.botCanRead === true);
  if (request?.anchor && !live) return 'La lecture d’un ancien échange est désactivée sur ce serveur.';
  if (request?.anchor && !canRead) return 'Pour lire ce message, toi et le bot devez pouvoir consulter l’historique de ce salon.';
  const words = question.toLowerCase().replace(/^[\s,.!?]+|[\s,.!?]+$/gu, '')
    .replace(/^clawd[\s,.!?]+|[\s,.!?]+clawd$/gu, '').trim();
  const greeting = /^(?:yo|salut|slt|s[ae]l[ae]m|coucou|cc|wesh|bonjour|bonsoir|hello|hey|ça va(?: bg)?)[\s.!?]*$/u.test(words);
  const social = greeting || /^(?:merci|t['’]es qui|qui es[- ]tu)$/u.test(words);
  const history = !greeting && live && canRead && request ? await readChannelContext(guildId, channelId, userId, request) : undefined;
  if (history?.error && (!request?.previousReply || request.anchor)) return history.error;
  const vector = social ? null : await embed(question).then(v => JSON.stringify(v)).catch(() => null);
  const [profile, recent, knowledge, summaries] = await Promise.all([
    input.automated ? undefined : memberProfile(guildId, userId),
    live || greeting ? history?.messages ?? [] : canRead ? recentMessages(guildId, channelId, userId) : [],
    !social ? retrieveKnowledge(guildId, canRead ? channelId : null, question, vector) : [],
    !social && canRead ? retrieveSummaries(guildId, channelId, question, vector) : [],
  ]);
  const promptFor = (entries: typeof recent) => buildPrompt({
    interlocutor: privateContent(input.displayName) ? 'membre' : input.displayName,
    recent: entries.filter(m => !privateContent(m.content) && !privateContent(m.author_name)),
    knowledge: knowledge.filter(k => !privateContent(k.chunk) && !privateContent(k.source)),
    summaries: summaries.filter(s => !privateContent(s)), question, profile, owner: input.owner, automated: input.automated,
  });
  const modified = 'La mémoire du serveur a changé pendant la recherche. Relance ta question.';
  const checkAccess = async () => {
    if (canRead && request?.canStillRead && !request.canStillRead()) return 'L’accès à l’historique de ce salon a changé.';
    if (await memoryRevision(guildId) !== revision) return modified;
  };
  const invalid = await checkAccess();
  if (invalid) return invalid;
  const text = await conversationReply(promptFor(recent), { guildId, channelId }, history?.more && request
    ? async limit => {
      const invalid = await checkAccess();
      if (invalid) return { stop: invalid };
      if (await input.isPaused?.()) return { stop: '' };
      const expanded = await readChannelContext(guildId, channelId, userId, request, limit);
      if (expanded.error !== undefined) return { stop: expanded.error };
      if (await input.isPaused?.()) return { stop: '' };
      const changed = await checkAccess();
      return changed ? { stop: changed } : { messages: promptFor(expanded.messages), more: expanded.more };
    }
    : undefined);
  const changed = await checkAccess();
  if (changed) return changed;
  if (profile && JSON.stringify(await memberProfile(guildId, userId)) !== JSON.stringify(profile)) {
    return 'Ta fiche vient de changer. Redemande-moi avec tes nouvelles préférences.';
  }
  return text;
}
