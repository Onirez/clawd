import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, MessageType, PermissionFlagsBits, Routes,
  type ButtonInteraction, type Message, type MessageReplyOptions } from 'discord.js';
import { historyPermissions } from '../services/channelContext.js';
import { commandRegistration } from '../deploy-commands.js';
import { inAgents } from './scope.js';
import { maySyncCommands, syncButtonId } from './commandSync.js';

type Pin = { method: 'PUT' | 'DELETE'; route: ReturnType<typeof Routes.channelMessagesPin> };
type Operation = Pin | ReturnType<typeof commandRegistration>;
type Plan = {
  operation: Operation; requester: string; guild: string; channel: string;
  planMessage: string; explicitlyMentioned: boolean; expires: number;
};
type Origin = Pick<Plan, 'requester' | 'guild' | 'channel' | 'explicitlyMentioned'>;
type SendPlan = (payload: Pick<MessageReplyOptions, 'content' | 'files' | 'components' | 'allowedMentions'>) => Promise<{ id: string }>;
const pending = new Map<string, Plan>();
const lifetime = 5 * 60_000;

export function requestedAction(text: string) {
  if (/^épingle(?: ce message)?[.!]?$/iu.test(text)) return 'pin';
  if (/^désépingle(?: ce message)?[.!]?$/iu.test(text)) return 'unpin';
  if (text.toLowerCase() === 'synchronise les commandes') return 'commands';
}

export async function proposeAction(message: Message<true>, action: 'pin' | 'unpin' | 'commands', explicitlyMentioned: boolean) {
  let operation: Operation;
  if (action === 'commands') {
    if (!(await maySyncCommands(message.client, message.author.id, message.guildId))) {
      await message.reply('Cette synchronisation est réservée au propriétaire de l’application dans la portée configurée.');
      return;
    }
    operation = commandRegistration();
  } else {
    const ref = message.reference;
    if (message.type !== MessageType.Reply || !ref?.messageId || ref.channelId !== message.channelId) {
      await message.reply('Réponds au message à épingler ou désépingler dans ce salon.');
      return;
    }
    const required = historyPermissions(message.channel) | PermissionFlagsBits.PinMessages;
    if (!message.member?.permissionsIn(message.channel).has(required) ||
        !message.guild.members.me?.permissionsIn(message.channel).has(required)) {
      await message.reply('Toi et le bot devez pouvoir lire l’historique et épingler des messages dans ce salon.');
      return;
    }
    operation = { method: action === 'pin' ? 'PUT' : 'DELETE', route: Routes.channelMessagesPin(message.channelId, ref.messageId) };
  }
  await publishPlan(operation, { requester: message.author.id, guild: message.guildId, channel: message.channelId, explicitlyMentioned },
    payload => message.reply(payload));
}

async function publishPlan(operation: Operation, origin: Origin, send: SendPlan) {
  const id = randomUUID();
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('plan:confirm:' + id).setLabel('Confirmer').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('plan:cancel:' + id).setLabel('Annuler').setStyle(ButtonStyle.Secondary),
  );
  const title = 'body' in operation ? 'Remplacer la liste complète des commandes ' + (operation.guild ? 'de ce serveur' : 'globales de l’application')
    : operation.method === 'PUT' ? 'Épingler ce message' : 'Désépingler ce message';
  const detail = 'body' in operation
    ? 'Le menu contiendra ' + operation.body.map(c => '/' + c.name).sort().join(', ') + '. Le fichier joint contient la requête complète.'
    : 'Aucun corps de requête.';
  const response = await send({
    content: `**${title}**\n\`${operation.method} ${operation.route}\`\n${detail} Tu as cinq minutes pour confirmer.`,
    files: 'body' in operation ? [{ attachment: Buffer.from(JSON.stringify(operation.body, null, 2)), name: 'commandes.json' }] : [],
    components: [buttons], allowedMentions: { parse: [], repliedUser: false },
  });
  pending.set(id, { ...origin, operation, planMessage: response.id, expires: Date.now() + lifetime });
  setTimeout(() => pending.delete(id), lifetime).unref();
}

export async function handlePlanButton(i: ButtonInteraction) {
  if (!i.inGuild() || i.user.bot) return;
  if (i.customId === syncButtonId) {
    if (!inAgents(i.channel)) return;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (!(await maySyncCommands(i.client, i.user.id, i.guildId).catch(() => false))) {
      await i.editReply('Cette synchronisation est réservée au propriétaire de l’application dans la portée configurée.');
      return;
    }
    await publishPlan(commandRegistration(), { requester: i.user.id, guild: i.guildId, channel: i.channelId, explicitlyMentioned: false },
      payload => i.editReply(payload));
    return;
  }
  const match = /^plan:(confirm|cancel):([0-9a-f-]{36})$/.exec(i.customId);
  if (!match) return;
  const id = match[2]!;
  const plan = pending.get(id);
  if (!plan || plan.requester !== i.user.id || plan.guild !== i.guildId || plan.channel !== i.channelId ||
      plan.planMessage !== i.message.id || (!plan.explicitlyMentioned && !inAgents(i.channel)) || plan.expires <= Date.now()) return;
  pending.delete(id); // Retirer avant tout await rend la confirmation à usage unique.
  if (match[1] === 'cancel') {
    await i.update({ content: 'Plan annulé.', components: [], attachments: [] });
    return;
  }
  await i.deferUpdate();
  const op = plan.operation;
  const required = historyPermissions(i.channel) | PermissionFlagsBits.PinMessages;
  const permitted = 'body' in op ? await maySyncCommands(i.client, i.user.id, i.guildId).catch(() => false)
    : i.memberPermissions?.has(required) && i.appPermissions?.has(required);
  if (!permitted) {
    await i.editReply({ content: 'Plan refusé. Les permissions requises ne sont plus réunies.', components: [], attachments: [] });
    return;
  }
  let result: string;
  try {
    if ('body' in op) {
      await i.client.rest.put(op.route, { body: op.body });
      result = 'Commandes synchronisées.';
      console.log(result, op.body.map(command => '/' + command.name).sort().join(', '));
    } else if (op.method === 'PUT') {
      await i.client.rest.put(op.route);
      result = 'Message épinglé.';
    } else {
      await i.client.rest.delete(op.route);
      result = 'Message désépinglé.';
    }
  } catch {
    result = 'Discord n’a pas confirmé la modification. Vérifie son état avant de réessayer.';
  }
  await i.editReply({ content: result, components: [], attachments: [] });
}
