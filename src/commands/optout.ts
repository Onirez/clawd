import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { Command } from './index.js';
import { toggleOptOut } from '../core/memory.js';

export const optout: Command = {
  data: new SlashCommandBuilder().setName('optout').setDescription('Active ou désactive le traitement de tes messages sur ce serveur'),
  async execute(i) {
    if (!i.guildId) return;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const disabled = await toggleOptOut(i.guildId, i.user.id);
    await i.editReply(disabled ? 'Opt-out actif. Ta mémoire a été effacée. Utilise /optout pour réactiver le bot.'
      : 'Opt-out levé. Tu peux de nouveau utiliser le bot.');
  },
};
