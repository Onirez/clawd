import { Interaction, MessageFlags } from 'discord.js';
import { commandMap } from '../commands/index.js';
import { inAgents } from '../discord/scope.js';
import { handlePlanButton } from '../discord/actionPlan.js';

export async function onInteractionCreate(interaction: Interaction): Promise<void> {
  if (!interaction.inGuild() || interaction.user.bot) return;
  if (interaction.isButton()) {
    await handlePlanButton(interaction).catch(() => console.error('Impossible de traiter le bouton du plan Discord.'));
    return;
  }
  if (!interaction.isChatInputCommand()) return;
  if (!inAgents(interaction.channel)) return;
  const command = commandMap.get(interaction.commandName);
  if (!command) {
    console.warn(`⚠️ Commande inconnue : ${interaction.commandName}`);
    return;
  }

  try {
    const required = command.data.toJSON().default_member_permissions;
    if (required && !interaction.memberPermissions?.has(BigInt(required))) {
      await interaction.reply({ content: 'Tu n’as pas les permissions requises dans ce salon.', flags: MessageFlags.Ephemeral });
      return;
    }
    await command.execute(interaction);
  } catch (e) {
    console.error(`❌ /${interaction.commandName}:`, e);
    const payload = {
      content: '❌ Une erreur est survenue. Réessaie dans un instant.',
      flags: MessageFlags.Ephemeral,
    } as const;
    if (interaction.deferred && !interaction.replied) {
      await interaction.editReply({ content: payload.content }).catch(() => {});
    } else if (interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
}
