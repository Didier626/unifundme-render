import { useSyncExternalStore } from 'react';

interface ChatDraft {
  text: string;
  sending: boolean;
  sendFailed: boolean;
}

const emptyDraft: ChatDraft = { text: '', sending: false, sendFailed: false };
const drafts = new Map<string, ChatDraft>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function readDraft(key: string): ChatDraft {
  const cached = drafts.get(key);
  if (cached) return cached;

  try {
    const text = window.sessionStorage.getItem(key);
    if (text) {
      const draft = { ...emptyDraft, text };
      drafts.set(key, draft);
      return draft;
    }
  } catch {
    // The in-memory draft remains usable when browser storage is unavailable.
  }
  return emptyDraft;
}

function updateDraft(key: string, draft: ChatDraft) {
  drafts.set(key, draft);
  try {
    if (draft.text) window.sessionStorage.setItem(key, draft.text);
    else window.sessionStorage.removeItem(key);
    if (!draft.text && !draft.sending && !draft.sendFailed) drafts.delete(key);
  } catch {
    // Keep the latest value in memory, including a cleared draft.
  }
  listeners.forEach(listener => listener());
}

export function useChatDraft(userId: string, conversationId: string) {
  const key = `chat-draft:${userId}:${conversationId}`;
  const draft = useSyncExternalStore(subscribe, () => readDraft(key));

  function editDraft(text: string) {
    updateDraft(key, { ...readDraft(key), text, sendFailed: false });
  }

  async function sendDraft(send: (content: string) => Promise<void>) {
    const current = readDraft(key);
    const content = current.text.trim();
    if (!content || current.sending) return false;

    const pending = { ...current, sending: true, sendFailed: false };
    updateDraft(key, pending);
    try {
      await send(content);
      const latest = readDraft(key);
      // Edits made after submission are a new draft, even if the text matches.
      updateDraft(key, latest === pending ? emptyDraft : { ...latest, sending: false });
    } catch {
      updateDraft(key, { ...readDraft(key), sending: false, sendFailed: true });
    }
    return true;
  }

  return { ...draft, editDraft, sendDraft };
}
