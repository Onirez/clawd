import type { Message, TextBasedChannel } from 'discord.js';
import type { HistoryLimit } from '../core/conversation.js';
import { isProfileExchange } from '../core/memberProfile.js';

// Lire uniquement ce que Discord affiche. Les identifiants de boutons et les URL de téléchargement restent internes.
function componentText(component: object): string[] {
  const lines: string[] = [];
  if ('content' in component && typeof component.content === 'string') lines.push(component.content);
  if ('label' in component && typeof component.label === 'string') lines.push(component.label);
  if ('components' in component && Array.isArray(component.components)) lines.push(...component.components.flatMap(componentText));
  if ('accessory' in component && component.accessory && typeof component.accessory === 'object') lines.push(...componentText(component.accessory));
  return lines;
}

export function messageText(message: Message) {
  const lines = [message.content];
  for (const embed of message.embeds ?? []) {
    lines.push(embed.author?.name ?? '', embed.title ?? '', embed.description ?? '');
    for (const field of embed.fields ?? []) lines.push(field.name + ' — ' + field.value);
    lines.push(embed.footer?.text ?? '');
    if (!embed.description && !embed.title && (embed.image || embed.thumbnail)) lines.push('[Image intégrée]');
  }
  for (const component of message.components ?? []) lines.push(...componentText(component));
  for (const file of message.attachments?.values() ?? []) lines.push('[Pièce jointe : ' + file.name + ']');
  for (const sticker of message.stickers?.values() ?? []) lines.push('[Sticker : ' + sticker.name + ']');
  if (message.poll) {
    lines.push(message.poll.question.text ?? '');
    for (const answer of message.poll.answers.values()) lines.push(answer.text ?? '');
  }
  return lines.filter(Boolean).join('\n').trim();
}

export const hiddenProfileText = '[Échange sur une fiche de conversation. La fiche règle le surnom, le ton et la longueur des réponses.]';

export function historyText(message: Message, botId: string | undefined, anchor: string | undefined, ownProfile: boolean) {
  const text = messageText(message);
  if (isProfileExchange(message.content, message.author.id === botId && !message.webhookId, botId)) {
    if (message.id !== anchor) return '';
    if (!ownProfile) return hiddenProfileText;
  }
  return text || (message.id === anchor ? '[Message Discord sans texte. Son contenu visuel ou sonore n’a pas été transmis.]' : '');
}

export async function fetchHistory(channel: TextBasedChannel, before: string, anchor: string | undefined, limit: HistoryLimit) {
  const page = await channel.messages.fetch({ ...(anchor ? { around: anchor } : { before }), limit, cache: false }).catch(() => null);
  if (!anchor || page?.has(anchor)) return page;
  // Une fenêtre autour d’un message n’assure pas que Discord a effectivement renvoyé la cible.
  const target = await channel.messages.fetch({ message: anchor, force: true, cache: false }).catch(() => null);
  if (target?.id !== anchor || target.channelId !== channel.id) return page;
  const messages = new Map<string, Message>(page);
  messages.set(anchor, target);
  return messages;
}
