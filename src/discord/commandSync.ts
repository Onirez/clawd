import type { Client } from 'discord.js';
import { config } from '../config.js';

export const syncButtonId = 'commands:preview';

export function isKnownOwner(client: Client, userId: string) {
  const owner = client.application?.owner;
  return !!owner && ('ownerId' in owner ? owner.ownerId : owner.id) === userId;
}

export async function isApplicationOwner(client: Client, userId: string) {
  const owner = (await client.application?.fetch())?.owner;
  return !!owner && ('ownerId' in owner ? owner.ownerId : owner.id) === userId;
}

export async function maySyncCommands(client: Client, userId: string, guildId: string | null) {
  if (!guildId || (config.guildId && guildId !== config.guildId)) return false;
  return isApplicationOwner(client, userId);
}
