import { Routes, InteractionContextType } from 'discord.js';
import { config } from './config.js';
import { commands } from './commands/index.js';

export function commandRegistration() {
  const guild = config.guildId;
  const route = guild ? Routes.applicationGuildCommands(config.discordClientId, guild) : Routes.applicationCommands(config.discordClientId);
  const body = commands.map(c => guild ? c.data.toJSON() : { ...c.data.toJSON(), contexts: [InteractionContextType.Guild] });
  return { method: 'PUT' as const, route, body, guild };
}
