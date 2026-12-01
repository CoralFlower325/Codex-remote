import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createComposerDrafts, type ComposerInput } from '../composer-drafts';

const DraftsContext = createContext<ReturnType<typeof createComposerDrafts> | null>(null);

const browserStorage = {
  getItem: (key: string) => sessionStorage.getItem(key),
  setItem: (key: string, value: string) => sessionStorage.setItem(key, value),
  removeItem: (key: string) => sessionStorage.removeItem(key)
};

export function createBrowserComposerDrafts(authenticated = true) {
  const drafts = createComposerDrafts(authenticated ? browserStorage : undefined);
  return { ...drafts, authorize: () => drafts.restoreFrom(browserStorage) };
}

export function ComposerDrafts({ children, value }: {
  children: ReactNode;
  value?: ReturnType<typeof createComposerDrafts>;
}) {
  const [drafts] = useState(() => value ?? createBrowserComposerDrafts());
  return <DraftsContext.Provider value={drafts}>{children}</DraftsContext.Provider>;
}

export function useComposerDraft(key: string, temporary: boolean, initial?: ComposerInput) {
  const shared = useContext(DraftsContext);
  const [local] = useState(() => createComposerDrafts());
  const owner = useMemo(() => (temporary ? local : shared ?? local).open(key, initial),
    [shared, local, temporary, key]);
  const draft = useSyncExternalStore(owner.subscribe, owner.get, owner.get);
  return { ...draft, owner };
}
