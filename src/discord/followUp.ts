import { MessageType, type Message } from 'discord.js';

const windowMs = 3 * 60_000;
const rooms = new Map<string, {
  member: string;
  lastId: string;
  replyId?: string;
  expires: ReturnType<typeof setTimeout>;
}>();

function close(room: string) {
  const current = rooms.get(room);
  if (current) clearTimeout(current.expires);
  rooms.delete(room);
}

function standaloneText(message: Message) {
  const text = message.content.trim();
  return message.type === MessageType.Default && !message.reference && !!text &&
    !/(?:<@(?:[!&])?\d+>|@everyone\b|@here\b)/iu.test(text) &&
    !(text.startsWith('>') || text.startsWith('`')) &&
    !/^(?:ok(?:ay)?|merci(?: beaucoup)?|bonne nuit|à plus|[aà]\+)[\s.!👍]*$/iu.test(text);
}

// Le suivi commence quand Discord confirme la publication de la réponse au membre.
export function beginHumanTurn(message: Message, direct: boolean) {
  const room = message.channelId;
  const previous = rooms.get(room);
  if (previous && /^\d+$/.test(previous.lastId) && /^\d+$/.test(message.id) && BigInt(message.id) <= BigInt(previous.lastId)) return;
  const sameMember = previous?.member === message.author.id;
  const continuing = sameMember && standaloneText(message);
  if (!direct && continuing && !previous.replyId) return;
  const priorReply = sameMember ? previous.replyId : undefined;
  close(room);
  if (!direct && !(priorReply && continuing)) return;

  const state = {
    member: message.author.id, lastId: message.id, replyId: undefined as string | undefined,
    expires: setTimeout(() => close(room), windowMs).unref(),
  };
  rooms.set(room, state);
  return {
    priorReply,
    continuation: continuing && !!priorReply,
    active: () => rooms.get(room) === state,
    published(id: string | undefined) {
      if (!id || rooms.get(room) !== state) return;
      state.lastId = id;
      state.replyId = id;
      state.expires.refresh();
    },
    finish() {
      if (!state.replyId && rooms.get(room) === state) close(room);
    },
  };
}
