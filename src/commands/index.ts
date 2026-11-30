import type { ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import { optout } from './optout.js';
import { help } from './help.js';

export interface Command {
  data: Pick<SlashCommandBuilder, 'name' | 'toJSON'>;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}

export const commands: Command[] = [optout, help];
export const commandMap = new Map(commands.map((c) => [c.data.name, c]));
