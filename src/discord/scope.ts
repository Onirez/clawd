import type { TextBasedChannel } from 'discord.js';

export const agentsCategoryId = '1574094410830844105';

export function inAgents(channel: TextBasedChannel | null): boolean {
  if (!channel || !('parentId' in channel)) return false;
  return channel.isThread() ? channel.parent?.parentId === agentsCategoryId : channel.parentId === agentsCategoryId;
}

export function mentionsBot(text: string, botId: string): boolean {
  // Une citation Discord et le code collé ne sont pas une interpellation.
  const ownWords = text.replace(/`{3}[\s\S]*?(?:`{3}|$)|``[^\n]*?``|`[^`\n]*`/g, '')
    .replace(/^[ \t]*>>>[ \t][\s\S]*$/gm, '').replace(/^[ \t]*>[^\n]*/gm, '');
  return new RegExp(`(?<!\\\\)<@!?${botId}>`).test(ownWords);
}
