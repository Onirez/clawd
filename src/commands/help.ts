import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { Command } from './index.js';
import { config } from '../config.js';
import { BOT_NAME } from '../discord/identity.js';
import { maySyncCommands, syncButtonId } from '../discord/commandSync.js';

export const help: Command = {
  data: new SlashCommandBuilder().setName('help').setDescription('ℹ️ Affiche l’aide du bot'),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const live = interaction.guildId && config.contextGuilds.includes(interaction.guildId);
    const embed = new EmbedBuilder()
      .setTitle(BOT_NAME)
      .setColor(0x57f287)
      .setDescription(
        'Je réponds à vos questions en m’appuyant sur la documentation du serveur ' +
        (live ? 'et sur les dix derniers messages de ce salon. Si un détail manque, je peux remonter à 25 puis à 50 messages. L’extrait est transmis à OpenRouter pour la réponse. /optout exclut tes messages.'
          : 'et sur les échanges adressés au bot dans ce salon.') +
        ' Dis « fais ma fiche » pour la créer, « montre-moi ma fiche » pour la consulter ou « supprime ma fiche » pour l’effacer.',
      )
      .addFields(
        { name: '/help', value: 'Affiche ce message.' },
        { name: '/optout', value: 'Efface ta mémoire sur ce serveur et désactive le traitement de tes messages. Réutilise la commande pour le réactiver.' },
      )
      .setFooter({ text: `Pour discuter, mentionne @${BOT_NAME}. Dans AGENTS, tu peux enchaîner sans mention pendant trois minutes après ma réponse, dans le même salon ou fil. Réponds à un ancien message pour le retrouver. Pour faire une pause ici, écris « @Clawd tais-toi ». Pour reprendre, « @Clawd tu peux reparler ».` });

    if (config.privacyUrl) embed.setURL(config.privacyUrl).addFields({
      name: 'Confidentialité',
      value: `[Consulter la notice du serveur](${config.privacyUrl})`,
    });
    const owner = await maySyncCommands(interaction.client, interaction.user.id, interaction.guildId).catch(() => false);
    const components = owner ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(syncButtonId).setLabel('Synchroniser les commandes').setStyle(ButtonStyle.Secondary),
    )] : [];
    await interaction.editReply({ embeds: [embed], components });
  },
};
