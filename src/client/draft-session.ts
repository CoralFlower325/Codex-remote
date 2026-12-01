// Shared by the login shell and the lazy workspace. A stale callback cannot write into a new session.
let generation = 0;
export const draftSession = () => generation;
export const contextKey = 'composer-context:v1';
export const omissionKey = 'composer-context:omitted';

export function clearPrivateDrafts(storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>): void {
  generation++;
  try {
    const tab = storage ?? sessionStorage;
    for (let i = tab.length - 1; i >= 0; i--) {
      const key = tab.key(i);
      if (key && (key === contextKey || key === omissionKey || key.startsWith('draft:') || key.startsWith('edit-draft:'))) {
        tab.removeItem(key);
      }
    }
  } catch { /* Optional tab storage may be unavailable. */ }
}

export function editDraftStorage(key: string) {
  const session = draftSession();
  return {
    read(): string | null {
      try { return session === draftSession() ? sessionStorage.getItem(key) : null; } catch { return null; }
    },
    write(text: string | null): void {
      if (session !== draftSession()) return;
      try {
        if (text === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, text);
      } catch { /* Editing and submitting still work without browser storage. */ }
    }
  };
}
