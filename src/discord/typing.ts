type TypingChannel = { id: string; sendTyping(): Promise<void> };

const active = new Map<string, { replies: number; timer: NodeJS.Timeout; refresh(): void }>();

/** Un seul indicateur par salon, même quand plusieurs réponses sont en préparation. */
export function startTyping(channel: TypingChannel): () => void {
  let session = active.get(channel.id);
  if (!session) {
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        await channel.sendTyping();
      } catch {
        // Un indicateur indisponible ne doit jamais empêcher la réponse.
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(refresh, 8_000);
    timer.unref();
    session = { replies: 0, timer, refresh };
    active.set(channel.id, session);
    session.refresh();
  }
  const current = session;
  current.replies++;
  return () => {
    if (--current.replies === 0) {
      clearInterval(current.timer);
      active.delete(channel.id);
    } else {
      // Discord efface l’indicateur quand le bot poste une réponse.
      current.refresh();
    }
  };
}
